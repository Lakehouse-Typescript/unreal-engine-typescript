import type { EngineAudio } from "./audio.js"
import { stationFiles } from "./radio-storage.js"
import { el } from "./timing.js"

type Song = { title: string; source: File | string }
const sources = ["station", "mirror", "local"] as const
type Source = (typeof sources)[number]
const labels = { station: "Sunset FM · Indie electronic", mirror: "Radio Mirror Park", local: "My music" }
const fileSong = (source: File): Song => ({
  title: source.name.replace(/\.[^.]+$/, "") || source.name,
  source,
})
type Icon = (name: "play" | "pause") => SVGElement
const input = (id: string) => el(id) as HTMLInputElement

/** The music player has its own transport. Pausing a race only suspends playback. */
export class CarRadio {
  private player = el("radioPlayer") as HTMLAudioElement
  private panel = el("radioPanel")
  private playlists: Record<Source, Song[]> = {
    station: JSON.parse(el("radioLibrary").textContent!),
    mirror: [],
    local: [],
  }
  private source: Source = "station"
  private browsing: Source = "station"
  private positions = { station: 0, mirror: 0, local: 0 }
  private busy = true
  private saved = false
  private storageNotice = ""
  private get current() {
    return this.positions[this.source]
  }
  private set current(value: number) {
    this.positions[this.source] = value
  }
  private playing = false
  private suspended = false
  private loaded?: Song
  private url?: string
  private error = ""
  private notice = 0
  private request = 0
  constructor(
    engine: EngineAudio,
    private icon: Icon,
  ) {
    el("radioLibrary").remove()
    el("radioButton").onclick = () => this.toggle()
    el("radioClose").onclick = () => this.close()
    el("radioPlay").onclick = () => this.togglePlay()
    el("radioNext").onclick = () => this.skip(1)
    el("radioPrev").onclick = () => this.skip(-1)
    for (const source of sources) el(source + "Tracks").onclick = () => this.browse(source)
    const picker = input("radioFiles")
    let destination: Source = "local"
    el("addMusic").onclick = () => {
      destination = this.browsing === "mirror" ? "mirror" : "local"
      picker.click()
    }
    picker.onchange = () => {
      const files = Array.from(picker.files ?? [])
      picker.value = ""
      if (!files.length) return
      const songs = this.playlists[destination]
      const first = songs.length
      songs.push(...files.map(fileSong))
      this.browse(destination)
      this.select(destination, first)
      if (destination === "mirror" && input("keepStation").checked) void this.saveStation()
    }
    input("keepStation").onchange = () => void this.saveStation()
    el("clearStation").onclick = () => void this.saveStation(true)
    void this.restoreStation()
    this.level("radioVolume", (value) => (this.player.volume = value))
    this.level("engineVolume", (value) => (engine.volume = value))
    document.addEventListener("pointerdown", (e) => {
      if (
        !this.panel.hidden &&
        e.target instanceof Node &&
        !this.panel.contains(e.target) &&
        !el("radioButton").contains(e.target)
      )
        this.close()
    })
    this.player.onended = () => {
      if (this.playing && !this.suspended) this.skip(1)
    }
    this.player.ontimeupdate = () => this.status()
    this.player.onloadedmetadata = () => this.status()
    this.browse("station")
    this.render()
  }

  private libraryControls() {
    const mirror = this.browsing === "mirror"
    const hasSongs = this.playlists.mirror.length > 0
    el("mirrorLibrary").hidden = !mirror || !hasSongs
    input("keepStation").disabled = this.busy
    for (const id of ["addMusic", "clearStation"]) {
      const button = el(id) as HTMLButtonElement
      button.disabled = mirror && this.busy
    }
    const notice = el("stationNotice")
    notice.hidden = !mirror || !this.storageNotice
    notice.textContent = this.storageNotice
  }
  private async restoreStation() {
    try {
      const files = await stationFiles()
      this.playlists.mirror = files.map(fileSong)
      this.saved = input("keepStation").checked = files.length > 0
    } catch {
      this.storageNotice = "Browser storage is unavailable. You can play files for this session."
    } finally {
      this.busy = false
      if (this.browsing === "mirror") this.browse("mirror")
      else this.libraryControls()
    }
  }
  private async saveStation(clear = false) {
    if (this.busy) return
    const keep = input("keepStation")
    const save = keep.checked && !clear
    this.busy = true
    this.storageNotice = save ? "Saving tracks…" : ""
    this.libraryControls()
    try {
      if (save || this.saved) {
        await stationFiles(save ? this.playlists.mirror.map((song) => song.source as File) : [])
      }
      this.saved = save
      if (clear) {
        keep.checked = false
        if (this.source === "mirror") {
          this.playing = false
          this.source = "station"
          this.player.removeAttribute("src")
          this.player.load()
          if (this.url) URL.revokeObjectURL(this.url)
          this.url = this.loaded = undefined
          this.sync(false)
        }
        this.playlists.mirror = []
        this.positions.mirror = 0
        if (this.browsing === "mirror") this.browse("mirror")
      }
      this.storageNotice = ""
    } catch {
      keep.checked = this.saved
      this.storageNotice = save
        ? this.saved
          ? "The previous playlist is saved. New tracks will play for this session."
          : "Couldn’t save this playlist. Your files are still playable for this session."
        : "Couldn’t remove the saved copy. Try again."
    } finally {
      this.busy = false
      this.libraryControls()
    }
  }
  private level(id: string, apply: (value: number) => void) {
    const slider = input(id)
    const key = "apex-gp-v1/" + id
    try {
      const saved = localStorage.getItem(key)
      if (saved !== null) slider.value = saved
    } catch {}
    const update = () => {
      apply(slider.valueAsNumber / 100)
      slider.nextElementSibling!.textContent = slider.value + "%"
    }
    slider.oninput = update
    slider.onchange = () => {
      try {
        localStorage.setItem(key, slider.value)
      } catch {}
    }
    update()
  }
  private get song() {
    return this.playlists[this.source][this.current]
  }
  private toggle() {
    if (!this.panel.hidden) {
      this.close()
      return
    }
    this.panel.hidden = false
    this.panel.scrollTop = 0
    el("radioButton").setAttribute("aria-expanded", "true")
    el("nowPlaying").hidden = true
    this.browse(this.source)
  }
  close() {
    if (this.panel.hidden) return
    if (this.panel.contains(document.activeElement)) el("radioButton").focus({ preventScroll: true })
    this.panel.hidden = true
    el("radioButton").setAttribute("aria-expanded", "false")
  }
  private browse(source: Source) {
    this.browsing = source
    for (const name of sources) el(name + "Tracks").setAttribute("aria-pressed", String(name === source))
    this.libraryControls()
    el("radioEmpty").textContent =
      source === "mirror"
        ? "Add your own Radio Mirror Park tracks to build this station."
        : "Choose audio files from your device to make a playlist."
    const list = el("radioList")
    list.replaceChildren()
    const songs = this.playlists[source]
    list.hidden = !songs.length
    el("radioEmpty").hidden = !!songs.length
    songs.forEach((song, index) => {
      const b = document.createElement("button")
      const num = document.createElement("span"),
        title = document.createElement("span")
      num.textContent = String(index + 1).padStart(2, "0")
      title.textContent = song.title
      b.append(num, title, this.icon("play"))
      b.title = song.title
      b.onclick = () => this.select(source, index)
      list.append(b)
    })
    this.markCurrent()
  }
  private markCurrent() {
    el("radioList")
      .querySelectorAll("button")
      .forEach((b, i) => {
        const selected = this.source === this.browsing && this.current === i
        b.setAttribute("aria-pressed", String(selected))
        b.lastElementChild!.replaceWith(this.icon(selected && this.playing ? "pause" : "play"))
      })
  }
  private select(source: Source, index: number) {
    if (this.source === source && this.current === index) {
      this.togglePlay()
      return
    }
    this.source = source
    this.current = index
    this.playing = true
    this.sync()
  }
  private tune(source: Source) {
    if (!this.playlists[source].length) {
      if (this.panel.hidden) this.toggle()
      this.browse(source)
      return
    }
    this.source = source
    this.browse(source)
    this.playing = true
    this.sync()
  }
  togglePlay() {
    this.playing = !this.playing
    this.sync()
  }
  skip(delta: number) {
    const size = this.playlists[this.source].length
    this.current = (this.current + delta + size) % size
    if (size === 1 && this.loaded === this.song) this.player.currentTime = 0
    this.playing = true
    if (this.browsing !== this.source) this.browse(this.source)
    this.sync()
  }
  setMuted(muted: boolean) {
    this.player.muted = muted
    this.status()
  }
  setSuspended(value: boolean) {
    if (value === this.suspended) return
    this.suspended = value
    if (value) el("nowPlaying").hidden = true
    this.sync(false)
  }
  private sync(announce = true) {
    const token = ++this.request
    const player = this.player
    this.error = ""
    if (!this.playing || this.suspended) player.pause()
    else {
      if (this.loaded !== this.song) {
        player.pause()
        if (this.url) URL.revokeObjectURL(this.url)
        this.loaded = this.song
        const source = this.song.source
        this.url = undefined
        if (typeof source === "string") player.src = source
        else {
          this.url = URL.createObjectURL(source)
          player.src = this.url
        }
      }
      void player.play().catch((err: unknown) => {
        if (token !== this.request) return
        this.playing = false
        this.loaded = undefined
        this.error =
          err instanceof DOMException && err.name === "NotAllowedError"
            ? "Press play to start music"
            : "Can't play this file. Choose another."
        this.render()
        this.toast(this.error)
      })
    }
    this.render()
    if (announce && !this.suspended) this.toast(this.playing ? this.song.title : "Radio paused")
  }
  private toast(message: string) {
    if (!this.panel.hidden) return
    const banner = el("nowPlaying")
    banner.hidden = false
    banner.querySelector("span")!.textContent = message
    clearTimeout(this.notice)
    this.notice = window.setTimeout(() => (banner.hidden = true), 2800)
  }
  private status() {
    const clock = (t: number) => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0")
    const a = this.player
    let message = this.error
    if (!message) {
      if (a.muted) message = "Sound muted · M"
      else if (!this.playing) message = this.loaded ? "Paused" : "Press play to tune in"
      else if (this.suspended) message = "Race paused"
      else if (Number.isFinite(a.duration)) message = clock(a.currentTime) + " / " + clock(a.duration)
      else message = "Tuning in…"
    }
    el("radioStatus").textContent = message
  }
  private render() {
    el("radioTitle").textContent = this.song.title
    this.panel.dataset.source = this.source
    el("radioStation").textContent = labels[this.source]
    el("radioPlay").replaceChildren(this.icon(this.playing ? "pause" : "play"))
    el("radioPlay").setAttribute("aria-label", this.playing ? "Pause music" : "Play music")
    el("radioButton").classList.toggle("on", this.playing)
    this.markCurrent()
    this.status()
  }
  handleKey(e: KeyboardEvent) {
    const k = e.code
    if (/^Digit[123]$/.test(k)) this.tune(sources[Number(k[5]) - 1])
    else if (k === "KeyN") this.toggle()
    else if (k === "KeyB") this.togglePlay()
    else if (k === "BracketLeft" || k === "BracketRight") this.skip(k === "BracketRight" ? 1 : -1)
    else if (!this.panel.hidden && k === "Escape") this.close()
    else {
      if (this.panel.contains(e.target as Node)) {
        if (e.target instanceof HTMLInputElement && k.startsWith("Arrow")) return true
        if (k === "Space" && (e.target instanceof HTMLButtonElement || e.target === input("keepStation")))
          return true
      }
      return false
    }
    e.preventDefault()
    return true
  }
}
