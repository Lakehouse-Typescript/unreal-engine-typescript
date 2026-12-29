import {
  createElement,
  Volume2,
  VolumeX,
  Keyboard,
  Maximize,
  Minimize,
  Camera,
  Gauge,
  Pause,
  Play,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Check,
  X,
  Zap,
  RotateCcw,
  House,
  Download,
  Radio,
  SkipBack,
  SkipForward,
  Music2,
  Plus,
} from "lucide"
import { Circuit } from "../src/circuit.js"
import { Race, type RaceOptions } from "../src/race.js"
import { Graphics, colors, drivers, grid } from "./graphics.js"
import { CarRadio } from "./radio.js"
import { EngineAudio } from "./audio.js"
import { Timing, clock, diagram, el, hex } from "./timing.js"

const icons = {
  sound: Volume2,
  mute: VolumeX,
  keys: Keyboard,
  expand: Maximize,
  shrink: Minimize,
  camera: Camera,
  gauge: Gauge,
  pause: Pause,
  play: Play,
  arrow: ArrowRight,
  left: ChevronLeft,
  right: ChevronRight,
  adjust: SlidersHorizontal,
  check: Check,
  x: X,
  bolt: Zap,
  restart: RotateCcw,
  home: House,
  download: Download,
  radio: Radio,
  previous: SkipBack,
  next: SkipForward,
  music: Music2,
  plus: Plus,
}
function icon(name: keyof typeof icons) {
  return createElement(icons[name], { width: "20", height: "20", "stroke-width": 2, "aria-hidden": "true" })
}
document
  .querySelectorAll<HTMLElement>("[data-icon]")
  .forEach((e) => e.replaceWith(icon(e.dataset.icon as keyof typeof icons)))
const button = (id: string) => el(id) as HTMLButtonElement
const modal = (id: string) => el(id) as HTMLDialogElement
const all = (selector: string) => Array.from(document.querySelectorAll<HTMLButtonElement>(selector))
const select = (b: HTMLElement, on: boolean) => b.setAttribute("aria-pressed", String(on))
const click = (id: string, action: () => void) => (button(id).onclick = action)
const audio = new EngineAudio()
const radio = new CarRadio(audio, icon)
type Venue = "monaco" | "monza"
const tracks = { monaco: new Circuit("monaco"), monza: new Circuit("monza") }
let venue: Venue = "monaco"
let livery = 0,
  view = 0
const settings: Required<RaceOptions> = {
  laps: 3,
  mode: "race",
  assist: true,
  difficulty: "sport",
  gearbox: "auto",
  compound: "medium",
}
type Phase = "menu" | "countdown" | "driving" | "paused" | "results"
let phase: Phase = "menu",
  remaining = 0,
  redLights = -1,
  lastFrame = 0
let game: Race | undefined, timing: Timing | undefined
let best: number | null = null,
  recordKey = "",
  oldBest: number | null = null
let messageTime = 0,
  lapCount = 0
let graphics: Graphics
const keys = new Set<string>()
const fingers = new Map<number, string>()
const active = (code: string) => keys.has(code) || Array.from(fingers.values()).includes(code)
interface ReplayPose {
  distance: number
  offset: number
  yaw: number
  heave: number
  pitch: number
  roll: number
}
const samples: { time: number; cars: ReplayPose[] }[] = []
function capture(game: Race) {
  if (samples.length && samples.at(-1)!.time >= game.time) return
  samples.push({
    time: game.time,
    cars: game.cars.map(({ distance, offset, yaw, suspension }) => ({
      distance,
      offset,
      yaw,
      heave: suspension.heave,
      pitch: suspension.pitch,
      roll: suspension.roll,
    })),
  })
}
function save() {
  if (!game) return
  capture(game)
  const file = JSON.stringify({ version: 1, layout: venue, color: grid[0], frames: samples })
  const url = URL.createObjectURL(new Blob([file], { type: "application/json" }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = "apex-" + venue + ".json"
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
function clear() {
  keys.clear()
  fingers.clear()
  all("#touch button").forEach((b) => b.classList.remove("active"))
}
function controls() {
  const menu = phase === "menu"
  radio.setSuspended(phase === "paused" || phase === "results")
  if (phase !== "driving") radio.close()
  document.body.dataset.phase = phase
  el("menu").hidden = !menu
  el("hud").hidden = menu
  el("telemetryButton").hidden = el("camera").hidden = el("pause").hidden = menu
  el("help").hidden = el("expand").hidden = !menu
  el("expand").hidden ||= !document.fullscreenEnabled
  el("lights").hidden = phase !== "countdown"
  el("shifts").hidden = game?.gearbox !== "manual"
  el("message").hidden = true
}
function refresh() {
  for (const b of all("[data-track]")) select(b, b.dataset.track === venue)
  const monaco = venue === "monaco"
  el("venue").textContent = monaco ? "Monte Carlo, Monaco" : "Lombardy, Italy"
  el("flag").classList.toggle("italy", !monaco)
  el("trackName").textContent = tracks[venue].name
  const race = settings.mode === "race"
  el("event").textContent = race ? "Grand Prix" : "Time trial"
  el("length").textContent = (tracks[venue].length / 1000).toFixed(3) + " km"
  el("lapsLabel").textContent = settings.laps + (settings.laps === 1 ? " lap" : " laps")
  el("driversLabel").textContent = race ? "10 drivers" : "Flying start"
  el("start").querySelector("span")!.textContent = race ? "Start race" : "Start trial"
  el("opponents").hidden = !race
  el("tyreTip").textContent = {
    soft: "Quick to warm up, high peak grip, faster wear.",
    medium: "Balanced grip and wear across a race stint.",
    hard: "Longer warm-up, steady grip over long runs.",
  }[settings.compound]
  el("assistText").textContent = settings.assist
    ? "Steering and braking help you follow the circuit. Steer to choose your line and pass rivals."
    : "Control steering and braking yourself. Watch for brake cues and ease onto the throttle on corner exit."
  if (settings.gearbox === "manual")
    el("assistText").textContent += " Shift with Q and E or the paddles near 12,500 rpm."
  for (const b of all("[data-field] button")) {
    const field = b.parentElement!.dataset.field as keyof RaceOptions
    select(b, String(settings[field]) === (b.value || b.textContent))
  }
  all("#paints button").forEach((b, i) => select(b, i === livery))
}
for (const b of all("[data-track]")) {
  const key = b.dataset.track as Venue
  b.querySelector("svg")!.innerHTML = diagram(tracks[key]).path
  b.onclick = () => {
    if (venue === key) return
    venue = key
    graphics.setCircuit(tracks[venue])
    refresh()
  }
}
for (const b of all("#lighting button")) {
  b.onclick = () => {
    graphics.setLighting(b.value === "sunset")
    for (const option of all("#lighting button")) select(option, option === b)
    graphics.render(null, view, 0)
  }
}
for (const [i, color] of colors.entries()) {
  const b = document.createElement("button")
  b.title = ["Rosso", "Azure", "Saffron", "Jade", "Silver"][i]
  b.setAttribute("aria-label", b.title)
  b.style.backgroundColor = hex(color)
  b.onclick = () => {
    livery = i
    graphics.livery(i)
    refresh()
  }
  el("paints").append(b)
}
for (const b of all("[data-field] button")) {
  b.onclick = () => {
    switch (b.parentElement!.dataset.field) {
      case "laps":
        settings.laps = Number(b.textContent)
        break
      case "mode":
        settings.mode = b.value === "time" ? "time" : "race"
        break
      case "difficulty":
        settings.difficulty = b.value as Required<RaceOptions>["difficulty"]
        break
      case "compound":
        settings.compound = b.value as Required<RaceOptions>["compound"]
        graphics.livery(livery, settings.compound)
        break
      case "gearbox":
        settings.gearbox = b.value === "auto" ? "auto" : "manual"
        break
      case "assist":
        settings.assist = b.value === "true"
        break
    }
    refresh()
  }
}
for (const b of all("[data-close]")) b.onclick = () => b.closest("dialog")!.close()
function hideDialog() {
  document.querySelector<HTMLDialogElement>("dialog[open]")?.close()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}
function start() {
  hideDialog()
  clear()
  audio.start()
  graphics.resetCamera()
  game = new Race(tracks[venue], settings)
  samples.length = 0
  capture(game)
  timing = new Timing(game)
  remaining = 3.9
  redLights = -1
  lastFrame = 0
  lapCount = 0
  recordKey = ["apex-gp-v2", venue, settings.mode, settings.assist, settings.gearbox, settings.compound].join(
    "/",
  )
  best = null
  try {
    const n = Number(localStorage.getItem(recordKey))
    if (Number.isFinite(n) && n > 0) best = n
  } catch {}
  oldBest = best
  phase = "countdown"
  controls()
  ticks()
  timing.update(best, true)
}
function pause() {
  if (phase !== "driving" && phase !== "countdown") return
  phase = "paused"
  clear()
  audio.update()
  controls()
  el("status").textContent = "Paused"
  el("finishTable").hidden = true
  el("summary").textContent =
    game!.track.name + "  /  Lap " + game!.player.lap + " of " + game!.laps + "  /  " + clock(game!.time)
  button("save").disabled = samples.length < 2
  el("resume").hidden = false
  modal("break").showModal()
}
function resume() {
  if (phase !== "paused") return
  hideDialog()
  audio.start()
  clear()
  lastFrame = 0
  phase = remaining > 0 ? "countdown" : "driving"
  controls()
}
function home() {
  hideDialog()
  clear()
  audio.update()
  game = timing = undefined
  phase = "menu"
  samples.length = 0
  controls()
}
function finish(race: Race) {
  phase = "results"
  capture(race)
  clear()
  audio.update()
  controls()
  const pos = race.standings.indexOf(race.player) + 1
  el("status").textContent =
    race.mode === "race" ? (pos === 1 ? "Victory" : "Finished  P" + pos) : "Trial complete"
  el("summary").textContent =
    race.track.name +
    "  /  " +
    clock(race.time) +
    "  /  " +
    (best !== oldBest ? "New best" : "Fastest lap") +
    " " +
    clock(race.player.bestLap)
  el("finishTable").hidden = false
  el("finishTable").innerHTML =
    race.mode === "time"
      ? race.player.lapTimes
          .map((t, i) => "<div><span>Lap " + (i + 1) + "</span><b>" + clock(t) + "</b></div>")
          .join("")
      : race.standings
          .map(
            (c, i) =>
              '<div class="' +
              (c === race.player ? "you" : "") +
              '"><span>' +
              (i + 1) +
              "  " +
              drivers[c.id] +
              "</span><b>" +
              (c.finishTime === null
                ? "+" + Math.ceil(race.player.distance - c.distance) + " m"
                : clock(c.finishTime)) +
              "</b></div>",
          )
          .join("")
  el("resume").hidden = true
  button("save").disabled = false
  modal("break").showModal()
}
function say(text: string, seconds = 1.25) {
  el("message").textContent = text
  el("message").hidden = false
  messageTime = seconds
}
function telemetry() {
  if (!game) return
  const show = el("telemetry").hasAttribute("hidden")
  el("telemetry").hidden = !show
  el("map").toggleAttribute("hidden", show)
  select(el("telemetryButton"), show)
  timing?.update(best, phase === "countdown")
}
function camera() {
  if (!game) return
  view = (view + 1) % 3
  say(["Chase", "T-cam", "Cockpit"][view], 0.84)
}
function sound() {
  audio.muted = !audio.muted
  radio.setMuted(audio.muted)
  if (!audio.muted) audio.start()
  el("sound").replaceChildren(icon(audio.muted ? "mute" : "sound"))
  select(el("sound"), !audio.muted)
  if (audio.muted) audio.update()
}
function ticks() {
  const count = Math.min(5, Math.floor((3.9 - remaining) / 0.61))
  if (count === redLights) return
  redLights = count
  if (count > 0) audio.tone(560)
  el("lights")
    .querySelectorAll("i")
    .forEach((light, i) => light.classList.toggle("on", i < count))
}
function shift(direction: 1 | -1) {
  if (phase === "driving") game?.shift(direction)
}
click("up", () => shift(1))
click("down", () => shift(-1))
click("start", start)
click("restart", start)
click("pause", pause)
click("resume", resume)
click("home", home)
click("sound", sound)
click("camera", camera)
click("telemetryButton", telemetry)
click("save", save)
click("setup", () => modal("options").showModal())
click("help", () => modal("controls").showModal())
click("expand", () => {
  void (
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
  ).catch(() => {})
})
document.onfullscreenchange = () =>
  el("expand").replaceChildren(icon(document.fullscreenElement ? "shrink" : "expand"))
modal("break").oncancel = (e) => {
  e.preventDefault()
  if (phase === "paused") resume()
  else home()
}
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.metaKey || e.altKey || e.ctrlKey) return
  const k = e.code
  if (modal("options").open || modal("controls").open) return
  if (phase === "paused" || phase === "results") {
    if (k === "KeyP") resume()
    return
  }
  if (radio.handleKey(e)) return
  if (k === "KeyM") {
    sound()
    return
  }
  if (phase === "menu") {
    if (k === "Enter" && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      start()
    }
    return
  }
  if (k === "Escape" || k === "KeyP") {
    e.preventDefault()
    pause()
    return
  }
  if (k === "KeyC") camera()
  if (k === "KeyT") telemetry()
  if (k === "KeyQ" || k === "KeyE") shift(k === "KeyE" ? 1 : -1)
  if (k === "KeyR" && phase === "driving") {
    game?.recover()
    graphics.resetCamera()
    say("Recovered", 0.8)
  }
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(k)) e.preventDefault()
  keys.add(k)
})
window.addEventListener("keyup", (e) => keys.delete(e.code))
window.addEventListener("blur", pause)
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause()
})
for (const b of all("#touch button")) {
  b.onpointerdown = (e) => {
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, b.dataset.key!)
    b.classList.add("active")
  }
  b.onlostpointercapture =
    b.onpointercancel =
    b.onpointerup =
      (e) => {
        fingers.delete(e.pointerId)
        b.classList.toggle("active", active(b.dataset.key!))
      }
  b.oncontextmenu = (e) => e.preventDefault()
}
const held: boolean[] = []
function input() {
  let pad: Gamepad | null | undefined
  try {
    pad = navigator.getGamepads?.()?.find((g) => g?.connected && g.mapping === "standard")
  } catch {}
  const pressed = (n: number) => pad?.buttons[n]?.pressed ?? false
  if (pressed(9) && !held[9]) {
    if (phase === "paused") resume()
    else if (phase === "menu" && !document.querySelector("dialog[open]")) start()
    else pause()
  }
  if (pressed(3) && !held[3] && phase === "driving") camera()
  for (const n of [4, 5]) if (pressed(n) && !held[n]) shift(n === 5 ? 1 : -1)
  if (!document.querySelector("dialog[open]")) {
    for (const n of [14, 15]) if (pressed(n) && !held[n]) radio.skip(n === 15 ? 1 : -1)
    if (pressed(12) && !held[12]) radio.togglePlay()
    if (pressed(13) && !held[13]) telemetry()
  }
  for (const n of [3, 4, 5, 9, 12, 13, 14, 15]) held[n] = pressed(n)
  if (!game) return
  const analog = pad?.axes[0] ?? 0
  game.input.steer =
    Number(active("KeyD") || active("ArrowRight")) - Number(active("KeyA") || active("ArrowLeft")) ||
    (Math.abs(analog) > 0.1 ? analog : 0)
  game.input.throttle = active("KeyW") || active("ArrowUp") ? 1 : (pad?.buttons[7]?.value ?? 0)
  game.input.brake = active("KeyS") || active("ArrowDown") ? 1 : (pad?.buttons[6]?.value ?? 0)
  game.input.boost = active("Space") || pressed(0)
}
function drive(r: Race, dt: number) {
  if (phase === "countdown") {
    remaining -= dt
    if (remaining > 0) {
      ticks()
      // The clutch holds the grid stationary while drivers build revs.
      if (r.mode === "race") {
        for (const car of r.cars) {
          const target =
            car === r.player
              ? r.input.throttle
              : Math.max(0, Math.min(1, 3.4 - remaining - (car.id % 4) * 0.17))
          car.throttle += (target - car.throttle) * (1 - Math.exp(-dt * 10))
          car.updateEngine()
        }
      }
    } else {
      dt = -remaining
      phase = "driving"
      controls()
      say("Go!", 0.85)
      audio.tone(1090, 0.38)
    }
  }
  if (phase === "driving") {
    // Split long display frames to keep replay sampling stable on lower frame rates.
    let delta = dt
    while (delta > 1e-8 && !r.finished) {
      const step = Math.min(delta, 1 / 15)
      r.advance(step)
      delta -= step
      if (r.time - samples.at(-1)!.time >= 1 / 15 - 1e-8) capture(r)
    }
    if (r.player.lapTimes.length > lapCount) {
      const last = r.player.lapTimes[lapCount++]
      if (best === null || last < best) {
        best = last
        try {
          localStorage.setItem(recordKey, String(best))
        } catch {}
        say("Best   " + clock(last), 2.4)
      } else say("Lap   " + clock(last), 2.4)
    }
    if (r.finished) {
      finish(r)
      return
    }
  }
  messageTime -= dt
  if (messageTime <= 0) el("message").hidden = true
  timing!.update(best, phase === "countdown")
  audio.update(r, view)
}
function frame(now: number) {
  const elapsed = lastFrame ? Math.max(0, (now - lastFrame) * 0.001) : 0
  lastFrame = now
  input()
  if (phase === "menu" && (modal("options").open || modal("controls").open)) {
    lastFrame = 0
    requestAnimationFrame(frame)
    return
  }
  if (phase === "menu" || phase === "driving" || phase === "countdown") {
    const dt = Math.min(0.25, elapsed)
    if (game) drive(game, phase === "countdown" ? Math.min(elapsed, 0.55) : dt)
    graphics.render(game ?? null, view, dt)
  }
  requestAnimationFrame(frame)
}
try {
  refresh()
  controls()
  graphics = new Graphics(el("view") as HTMLCanvasElement, tracks[venue])
  graphics.render(null, view, 0)
  el("loading").hidden = true
  requestAnimationFrame(frame)
} catch (error) {
  el("loading").textContent = "Open Apex GP in a browser with WebGL 2 enabled."
  console.error(error)
}
