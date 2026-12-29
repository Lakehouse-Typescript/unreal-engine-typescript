import { zipSync } from "fflate"
import {
  catalog,
  createLevel,
  playground,
  type PhysicsBackend,
  importModel,
  place,
  readLevel,
  saveLevel,
  unrealBundle,
  validateLevel,
  village,
  writeGLB,
  type Kind,
  type Level,
  type Model,
  type Placement,
} from "../src/index.js"
import { icon, insertIcons, type IconName } from "./icons.js"
import { Viewport, type Tool, type Shading } from "./viewport.js"

declare const PhysicsWorld:
  (new (options: { gravity: [number, number, number]; timestep: number }) => PhysicsBackend) | undefined
const physicsAvailable = typeof PhysicsWorld === "function"
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const button = (id: string) => el<HTMLButtonElement>(id)
const input = (id: string) => el<HTMLInputElement>(id)
const by = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector(q) as T
const press = (id: string, fn: () => void) => (button(id).onclick = fn)
const option = (id: string, on: boolean) => el(id).setAttribute("aria-pressed", String(on))
const text = (s: string) => {
  const t = document.createElement("span")
  t.textContent = s
  return t.innerHTML.replaceAll('"', "&quot;")
}
const groups: [string, Kind[]][] = [
  ["Buildings", ["tower", "cottage", "stall"]],
  ["Props", ["fountain", "lantern", "fence"]],
  ["Nature", ["pine", "tree", "flowers", "bush", "rock"]],
  ["Gameplay", ["player", "crystal"]],
  ["Meshes", ["cube", "sphere", "cylinder", "model"]],
]
const collapsed = new Set(["Nature"])
const popup = el("popup")
let timer = 0
function toast(msg: string) {
  el("toast").hidden = false
  el("toast").textContent = msg
  clearTimeout(timer)
  timer = window.setTimeout(() => (el("toast").hidden = true), 3000)
}
function report(e: unknown) {
  toast(e instanceof Error ? e.message : String(e))
}
type Item = [IconName, string, () => void, boolean?] | string
function menu(anchor: string, items: Item[]) {
  if (!popup.hidden && popup.dataset.anchor === anchor) {
    popup.hidden = true
    return
  }
  popup.dataset.anchor = anchor
  popup.replaceChildren()
  for (const item of items) {
    if (typeof item === "string") {
      const t = document.createElement(item ? "small" : "div")
      if (!item) t.className = "sep"
      t.textContent = item
      popup.append(t)
      continue
    }
    const [name, label, action, disabled] = item
    const b = document.createElement("button")
    b.setAttribute("role", "menuitem")
    b.innerHTML = icon(name, 15)
    b.append(label)
    b.disabled = !!disabled
    b.onclick = () => {
      popup.hidden = true
      try {
        action()
      } catch (e) {
        report(e)
      }
    }
    popup.append(b)
  }
  const box = el(anchor).getBoundingClientRect()
  popup.hidden = false
  popup.style.top = Math.max(6, Math.min(innerHeight - popup.offsetHeight - 6, box.bottom + 6)) + "px"
  popup.style.left = Math.max(6, Math.min(innerWidth - popup.offsetWidth - 7, box.left)) + "px"
  popup.scrollTop = 0
}
const dialog = el<HTMLDialogElement>("dialog")
function confirmBox(title: string, content: string, ok: string, action: () => void) {
  by("dialog h2").textContent = title
  by("dialog article").innerHTML = content
  by("dialog .primary").textContent = ok
  by("dialog .confirm").hidden = !ok
  dialog.returnValue = ""
  dialog.onclose = () => {
    if (dialog.returnValue === "ok")
      try {
        action()
      } catch (e) {
        report(e)
      }
  }
  dialog.showModal()
}
document.addEventListener("pointerdown", (e) => {
  const target = e.target as HTMLElement
  if (!popup.contains(target) && !target.closest("button#" + (popup.dataset.anchor || "popup")))
    popup.hidden = true
  if (!target.closest("aside,#showRight,#showLeft,#popup,dialog")) hidePanels()
})
function hidePanels() {
  el("left").classList.remove("shown")
  el("right").classList.remove("shown")
}
window.addEventListener("resize", () => {
  popup.hidden = true
  hidePanels()
})

const initial = el("initial")?.textContent
let level = initial ? readLevel(initial) : village()
let selected = level.actors[0]?.id ?? ""
let dirty = false
const viewport = new Viewport(el<HTMLCanvasElement>("viewport"), level)
insertIcons()
type Snapshot = { level: Level; selected: string }
const past: Snapshot[] = [],
  future: Snapshot[] = []
function snapshot() {
  return { level, selected }
}
function restore(s: Snapshot) {
  level = s.level
  selected = s.selected
  dirty = true
  render()
}
function undo() {
  const previous = past.pop()
  if (previous) {
    future.push(snapshot())
    restore(previous)
  }
}
function redo() {
  const next = future.pop()
  if (next) {
    past.push(snapshot())
    restore(next)
  }
}
function edit(change: (next: Level) => void, id?: string) {
  // Vertex arrays are immutable and shared between history entries.
  const next: Level = { ...level, actors: structuredClone(level.actors), models: { ...level.models } }
  try {
    change(next)
    validateLevel(next)
  } catch (e) {
    report(e)
    render()
    return
  }
  past.push(snapshot())
  if (past.length > 80) past.shift()
  future.length = 0
  restore({ level: next, selected: id ?? selected })
}
function current() {
  return level.actors.find((a) => a.id === selected)
}
function modify(update: Partial<Placement>) {
  edit((next) =>
    Object.assign(
      next.actors.find((a) => a.id === selected)!,
      update,
    ),
  )
}
function setSelection(id: string, reveal = true) {
  selected = id
  if (reveal) {
    const a = current()
    if (a) {
      const group = groups.find(([, kinds]) => kinds.includes(a.kind))!
      collapsed.delete(group[0])
      input("search").value = ""
    }
  }
  tree()
  inspector()
  tools()
  if (reveal) by(".row[aria-current=true]")?.scrollIntoView({ block: "nearest" })
}
function tree() {
  const search = input("search").value.trim().toLowerCase()
  const root = el("tree"),
    scroll = root.scrollTop
  root.replaceChildren()
  for (const [folder, kinds] of groups) {
    const taken = level.actors.filter(
      (a) =>
        kinds.includes(a.kind) &&
        [a.name, a.kind, catalog[a.kind]].some((s) => s.toLowerCase().includes(search)),
    )
    if (!taken.length) continue
    const show = !!search || !collapsed.has(folder)
    const row = document.createElement("button")
    row.className = "row group"
    row.setAttribute("aria-expanded", String(show))
    row.innerHTML =
      icon(show ? "down" : "right", 14) +
      icon(show ? "open" : "folderClosed", 16) +
      folder +
      "<small>" +
      taken.length +
      "</small>"
    row.onclick = () => {
      if (show) collapsed.add(folder)
      else collapsed.delete(folder)
      input("search").value = ""
      tree()
    }
    root.append(row)
    if (!show) continue
    for (const a of taken) {
      const item = document.createElement("button")
      item.className = "row"
      item.title = a.name
      item.dataset.id = a.id
      item.setAttribute("aria-current", String(a.id === selected))
      item.innerHTML = icon(a.kind, 15) + "<span>" + text(a.name) + "</span>"
      item.onclick = () => {
        if (selected === a.id && innerWidth > 900) viewport.focus()
        setSelection(a.id, false)
        hidePanels()
      }
      root.append(item)
    }
  }
  if (!root.childElementCount) root.innerHTML = '<p class="actorCount">No matching actors</p>'
  root.scrollTop = scroll
  el("actorCount").textContent = level.actors.length + " actors"
}
function numberField(id: string, label: string, v: number, axis = "", unit = "", step = 1) {
  return (
    '<div class="num">' +
    (axis ? "<b>" + axis + "</b>" : "") +
    '<input type="number" id="' +
    id +
    '" step="' +
    step +
    '" aria-label="' +
    label +
    '" value="' +
    Number(v.toFixed(3)) +
    '">' +
    unit +
    "</div>"
  )
}
function toggle(id: string, label: string, checked: boolean) {
  return (
    '<label class="toggle">' +
    label +
    '<input id="' +
    id +
    '" type="checkbox" ' +
    (checked ? "checked" : "") +
    "/></label>"
  )
}
function inspector() {
  const a = current(),
    root = el("properties")
  button("more").disabled = !a
  // During blur, retain the next input or checkbox under the pointer.
  const key = a ? a.kind + "/" + a.id : ""
  if (a && root.dataset.key === key) {
    input("actorName").value = a.name
    a.location.forEach((v, i) => (input("pos" + i).value = String(Number(v.toFixed(3)))))
    for (const field of ["yaw", "scale", "variant"] as const) {
      if (input(field)) input(field).value = String(Number(a[field].toFixed(3)))
    }
    input("cast").checked = a.shadows
    if (input("solid")) input("solid").checked = a.solid
    if (input("dynamic")) input("dynamic").checked = !!a.dynamic
    return
  }
  root.dataset.key = key
  if (!a) {
    root.innerHTML = "<section><p>Select an actor in the viewport or outliner to edit it.</p></section>"
    return
  }
  const editableVariant = !["player", "crystal", "model", "lantern", "tower", "fountain", "fence"].includes(
    a.kind,
  )
  root.innerHTML =
    '<div class="identity"><span class="tile">' +
    icon(a.kind) +
    '</span><div><input aria-label="Actor name" id="actorName" maxlength="80" value="' +
    text(a.name) +
    '"/><small>' +
    ({ player: "Character", crystal: "Collectible", cottage: "Interactive building" }[a.kind as string] ??
      "Static mesh") +
    "</small></div></div>" +
    "<section><h3>" +
    icon("move") +
    'Transform</h3><label>Location<span class="unit">cm</span></label><div class="coords">' +
    a.location.map((v, i) => numberField("pos" + i, "Location " + "XYZ"[i], v, "XYZ"[i])).join("") +
    "</div>" +
    '<div class="pair"><label for="yaw">Yaw</label>' +
    numberField("yaw", "Yaw", a.yaw, "", "°") +
    "</div>" +
    (a.kind !== "player"
      ? '<div class="pair"><label for="scale">Scale</label>' +
        numberField("scale", "Scale", a.scale, "", "×", 0.05) +
        "</div>"
      : "") +
    "</section><section><h3>" +
    icon("cube") +
    "Properties</h3>" +
    (editableVariant
      ? '<div class="pair"><label for="variant">Variant</label>' +
        numberField("variant", "Variant", a.variant) +
        "</div>"
      : "") +
    (!["player", "crystal"].includes(a.kind) ? toggle("solid", "Collision", a.solid) : "") +
    (physicsAvailable && (a.kind === "cube" || a.kind === "sphere")
      ? toggle("dynamic", "Simulate physics", !!a.dynamic)
      : "") +
    toggle("cast", "Cast shadow", a.shadows) +
    "</section>"
  input("actorName").onchange = (e) => modify({ name: (e.target as HTMLInputElement).value.trim() })
  for (let i = 0; i < 3; i++)
    input("pos" + i).onchange = () => {
      const location: [number, number, number] = [...current()!.location]
      location[i] = input("pos" + i).valueAsNumber
      modify({ location })
    }
  for (const id of ["yaw", "scale", "variant"])
    if (input(id)) input(id).onchange = () => modify({ [id]: input(id).valueAsNumber })
  if (input("solid"))
    input("solid").onchange = () =>
      modify({
        solid: input("solid").checked,
        ...(!input("solid").checked && current()?.dynamic ? { dynamic: false } : {}),
      })
  if (input("dynamic"))
    input("dynamic").onchange = () => modify({ dynamic: input("dynamic").checked, solid: true })
  input("cast").onchange = () => modify({ shadows: input("cast").checked })
}
function tools(mode = viewport.mode) {
  const a = current()
  viewport.select(a, mode)
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => {
    b.setAttribute("aria-pressed", String(viewport.mode === b.dataset.mode))
    b.disabled = b.dataset.mode === "scale" && a?.kind === "player"
  })
  button("focus").disabled = !a
}
function setClock(hour: number) {
  el("clock").textContent =
    String(Math.floor(hour)).padStart(2, "0") + ":" + String(Math.round(60 * (hour % 1))).padStart(2, "0")
}
function render() {
  viewport.stage.sync(level)
  viewport.shade(viewport.shading)
  el("levelName").textContent = level.name
  document.title = level.name + " · World Studio"
  input("time").value = String(level.sun)
  setClock(level.sun)
  button("undo").disabled = past.length === 0
  button("redo").disabled = future.length === 0
  tree()
  inspector()
  tools()
  el("status").textContent = dirty ? "Unsaved changes" : "Ready"
}

function newLevel(l: Level) {
  const apply = () => {
    level = l
    past.length = future.length = 0
    dirty = false
    input("search").value = ""
    selected = l.actors[0]?.id ?? ""
    viewport.reset()
    render()
  }
  if (dirty)
    confirmBox(
      "Replace current level?",
      "<p>Save a copy first to keep your edits to " + text(level.name) + ".</p>",
      "Replace level",
      apply,
    )
  else apply()
}
function remove() {
  if (!current()) return
  edit((l) => {
    const a = current()!
    l.actors = l.actors.filter((b) => b.id !== selected)
    if (a.model && !l.actors.some((b) => b.model === a.model)) delete l.models[a.model]
  }, "")
}
function duplicate() {
  const a = current()
  if (!a || a.kind === "player") return
  let seq = 1
  while (level.actors.some((o) => o.id === a.kind + "-copy-" + seq)) seq++
  const id = a.kind + "-copy-" + seq
  edit(
    (l) =>
      place(l, a.kind, {
        ...a,
        id,
        name: a.name.slice(0, 75) + " copy",
        location: [a.location[0], a.location[1] + 150, a.location[2]],
      }),
    id,
  )
  tools("translate")
  setSelection(id)
}
function add(kind: Kind, model?: Model, name?: string) {
  const [x, y] = viewport.target
  // Place on a clear patch beside the orbit target, with a little room around the player.
  let location: [number, number, number] = [x, y, 0]
  const footprint = (k: Kind) =>
    (
      ({
        cottage: 330,
        tower: 250,
        fountain: 220,
        stall: 195,
        tree: 115,
        pine: 90,
        model: 150,
        fence: 130,
      }) as Partial<Record<Kind, number>>
    )[k] ?? 58
  for (let i = 0; i < 400; i++) {
    const r = Math.ceil(Math.sqrt(i)) * 65,
      angle = i * 2.39996323
    const a = Math.round(x - r * Math.cos(angle)),
      b = Math.round(y + r * Math.sin(angle))
    if (
      level.actors.every(
        (other) =>
          Math.hypot(a - other.location[0], b - other.location[1]) >=
          footprint(kind) + footprint(other.kind) * other.scale,
      )
    ) {
      location = [a, b, 0]
      break
    }
  }
  let i = 1
  while (level.actors.some((a) => a.id === kind + "-" + i) || Object.hasOwn(level.models, kind + "-" + i)) i++
  const id = kind + "-" + i
  edit((l) => {
    if (model) l.models[id] = model
    place(l, kind, {
      id,
      location,
      yaw: kind === "player" ? 0 : 180,
      ...(model ? { name, model: id, solid: false } : {}),
    })
  }, id)
  if (!current()) return
  tools("translate")
  setSelection(id)
  hidePanels()
}
function addMenu() {
  const items: Item[] = [["import", "Import GLB…", () => input("meshFile").click()]]
  for (const [name, kinds] of groups) {
    items.push(name)
    for (const k of kinds)
      if (k !== "model")
        items.push([
          k,
          catalog[k],
          () => add(k),
          k === "player" && level.actors.some((a) => a.kind === "player"),
        ])
  }
  menu("add", items)
}
function download(name: string, data: string | Uint8Array, type: string) {
  const blob = new Blob([typeof data === "string" ? data : new Uint8Array(data)], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}
const filename = () => level.name.replace(/[^a-zA-Z0-9_-]+/g, "-").toLowerCase()
function save() {
  download(filename() + ".json", saveLevel(level), "application/json")
  dirty = false
  el("status").textContent = "Saved"
  toast("Level downloaded")
}
function exportLevel(unreal: boolean) {
  toast("Preparing " + (unreal ? "Unreal bundle" : "scene") + "…")
  setTimeout(() => {
    try {
      const actors = viewport.stage.exportActors()
      if (unreal) {
        const files = unrealBundle(actors, level.name)
        download(filename() + "-unreal.zip", zipSync(files, { level: 3 }), "application/zip")
      } else download(filename() + ".glb", writeGLB(actors), "model/gltf-binary")
      toast(unreal ? "Extract the ZIP and run import_level.py in Unreal Editor." : "GLB downloaded")
    } catch (e) {
      report(e)
    }
  }, 40)
}
input("levelFile").onchange = async () => {
  const file = input("levelFile").files?.[0]
  input("levelFile").value = ""
  if (file)
    try {
      newLevel(readLevel(await file.text()))
    } catch (e) {
      report(e)
    }
}
input("meshFile").onchange = async () => {
  const file = input("meshFile").files?.[0]
  input("meshFile").value = ""
  if (file)
    try {
      add(
        "model",
        importModel(new Uint8Array(await file.arrayBuffer())),
        file.name.replace(/\.glb$/i, "").slice(0, 80) || "Mesh",
      )
    } catch (e) {
      report(e)
    }
}
press("project", () =>
  menu("project", [
    [
      "rename",
      "Rename level…",
      () =>
        confirmBox(
          "Rename level",
          '<input id="newName" aria-label="Level name" maxlength="80" value="' + text(level.name) + '">',
          "Rename",
          () => edit((l) => (l.name = input("newName").value.trim())),
        ),
    ],
    [
      "new",
      "New level",
      () => {
        const l = createLevel()
        place(l, "player")
        newLevel(l)
      },
    ],
    ["open", "Open level…", () => input("levelFile").click()],
    ["save", "Save level", save],
    ["undo", "Undo", undo, !past.length],
    ["redo", "Redo", redo, !future.length],
    "",
    ...(physicsAvailable ? [["boxes", "Physics Yard", () => newLevel(playground())] as Item] : []),
    [
      "tree",
      "Generate village…",
      () =>
        confirmBox(
          "Generate a village",
          '<p>Seed</p><input type="number" id="seed" value="' + (level.seed + 1) + '">',
          "Generate",
          () => {
            const n = input("seed").valueAsNumber
            if (!Number.isSafeInteger(n)) throw new Error("Use an integer seed")
            newLevel(village(n))
          },
        ),
    ],
  ]),
)
press("add", addMenu)
press("more", () =>
  menu("more", [
    ["frame", "Frame selected", () => viewport.focus()],
    ["copy", "Duplicate", duplicate, current()?.kind === "player"],
    ["delete", "Delete", remove],
  ]),
)
press("export", () =>
  menu("export", [
    ["archive", "Unreal Editor bundle", () => exportLevel(true)],
    ["cube", "3D scene (.glb)", () => exportLevel(false)],
    ["json", "Level (.json)", save],
  ]),
)
press("open", () => input("levelFile").click())
press("save", save)
press("undo", undo)
press("redo", redo)
press("camera", () =>
  menu("camera", [
    ["orbit", "Perspective", () => viewport.reset()],
    ["top", "Overhead", () => viewport.reset("Overhead")],
    ["camera", "Front", () => viewport.reset("Front")],
    "",
    ["frame", "Frame selected", () => viewport.focus(), !current()],
  ]),
)
function shade(s: Shading) {
  viewport.shade(s)
  button("shade").innerHTML =
    icon(s === "Lit" ? "sun" : s === "Unlit" ? "moon" : "wire") + "<span>" + s + "</span>" + icon("down")
}
press("shade", () =>
  menu("shade", [
    ["sun", "Lit", () => shade("Lit")],
    ["moon", "Unlit", () => shade("Unlit")],
    ["wire", "Wireframe", () => shade("Wireframe")],
  ]),
)
press("focus", () => viewport.focus())
press("axis", () => viewport.reset())
press("grid", () => {
  viewport.toggleGrid()
  option("grid", viewport.gridVisible)
})
press("snap", () => {
  viewport.toggleSnap()
  option("snap", viewport.snapped)
})
press("showLeft", () => {
  hidePanels()
  el("left").classList.add("shown")
})
press("showRight", () => {
  hidePanels()
  el("right").classList.add("shown")
})
input("search").oninput = tree
input("time").oninput = () => {
  const hour = input("time").valueAsNumber
  setClock(hour)
  viewport.stage.setTime(hour)
  viewport.invalidate()
}
input("time").onchange = () => edit((l) => (l.sun = input("time").valueAsNumber))
input("shadows").onchange = () => {
  viewport.shadows = input("shadows").checked
  viewport.shade(viewport.shading)
}
document
  .querySelectorAll<HTMLButtonElement>("[data-mode]")
  .forEach((b) => (b.onclick = () => tools(b.dataset.mode as Tool)))
viewport.onSelect = (id) => setSelection(id)
viewport.onEdit = (a, done) => {
  if (done) modify(a)
  else {
    a.location.forEach((v, i) => (input("pos" + i).value = String(v)))
    input("yaw").value = String(a.yaw)
    if (input("scale")) input("scale").value = String(a.scale)
  }
}
viewport.onChange = () => (by("#camera span").textContent = viewport.view)
let oldShading: Shading = "Lit"
function enterPlay() {
  if (viewport.game) return
  try {
    viewport.play(
      level,
      PhysicsWorld && level.actors.some((a) => a.dynamic)
        ? new PhysicsWorld({ gravity: [0, 0, -9.8], timestep: 1 / 60 })
        : undefined,
    )
    hidePanels()
    oldShading = viewport.shading
    shade("Lit")
    document.body.classList.add("playing")
    el("toast").hidden = el("interact").hidden = true
    el("mission").hidden = false
    by(".progress").hidden = !viewport.game!.session.total
    el("mission").textContent = viewport.game!.session.total
      ? "Collect the sun crystals"
      : viewport.game!.session.dynamics
        ? "Push the balls into the blocks"
        : "Explore " + level.name
    el("stick").firstElementChild!.removeAttribute("style")
  } catch (e) {
    report(e)
  }
}
function stop() {
  if (!viewport.game) return
  viewport.stop()
  document.body.classList.remove("playing")
  shade(oldShading)
  render()
}
press("play", enterPlay)
press("stop", stop)
press("interact", () => {
  if (viewport.game) viewport.game.session.input.interact = true
})
press("jump", () => {
  if (viewport.game) viewport.game.session.input.jump = true
})
viewport.onPlayFrame = (controls) => {
  const { collected, total, nearestDoor, world } = controls.session
  const score = collected.size + " / " + total
  if (el("score").textContent !== score) el("score").textContent = score
  el("interact").hidden = !nearestDoor
  if (nearestDoor) el("interact").textContent = nearestDoor.open ? "E · Close door" : "E · Open door"
  if (total && collected.size === total) {
    el("mission").textContent = "All " + total + " sun crystals collected!"
    el("mission").hidden = false
  } else if (world.time > 3) el("mission").hidden = true
}
const stick = el("stick")
function joystick(e: PointerEvent) {
  if (!viewport.game || !stick.hasPointerCapture(e.pointerId)) return
  const box = stick.getBoundingClientRect(),
    dx = e.clientX - box.left - box.width / 2,
    dy = e.clientY - box.top - box.height / 2
  const m = Math.max(38, Math.hypot(dx, dy))
  viewport.game.stick = { x: dx / m, y: dy / m }
  by("#stick div").style.transform = "translate(" + (dx * 38) / m + "px," + (dy * 38) / m + "px)"
}
stick.onpointerdown = (e) => {
  stick.setPointerCapture(e.pointerId)
  joystick(e)
}
stick.onpointermove = joystick
stick.onlostpointercapture = () => {
  if (viewport.game) viewport.game.stick = { x: 0, y: 0 }
  by("#stick div").style.transform = ""
}
press("help", () =>
  confirmBox(
    "Keyboard shortcuts",
    [
      ["Select, move, rotate, scale", "Q W E R"],
      ["Frame selected", "F"],
      ["Reset view", "Home"],
      ["Meter grid", "G"],
      ["Search actors", "/"],
      ["Duplicate", "Ctrl D"],
      ["Delete actor", "Delete"],
      ["Save or open", "Ctrl S / O"],
      ["Undo or redo", "Ctrl Z / Shift Z"],
      ["Play or stop", "P / Esc"],
      ["Walk and sprint", "WASD + Shift"],
      ["Jump or use door", "Space / E"],
    ]
      .map(([action, keys]) => '<div class="keyline">' + action + "<kbd>" + keys + "</kbd></div>")
      .join(""),
    "",
    () => {},
  ),
)
window.addEventListener("keydown", (e) => {
  if (dialog.open) return
  if (viewport.game) {
    if (e.key === "Escape") stop()
    return
  }
  if (e.key === "Escape") {
    popup.hidden = true
    hidePanels()
    viewport.canvas.focus()
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault()
    if (e.target instanceof HTMLInputElement) e.target.blur()
    popup.hidden = true
    save()
    return
  }
  if (e.target instanceof HTMLInputElement && e.target.type !== "range" && e.target.type !== "checkbox") {
    if (e.key === "Enter") e.target.blur()
    return
  }
  const key = e.key.toLowerCase()
  const actions: Record<string, () => void> =
    e.metaKey || e.ctrlKey
      ? {
          o: () => input("levelFile").click(),
          d: duplicate,
          z: e.shiftKey ? redo : undo,
          y: redo,
        }
      : {
          q: () => tools("select"),
          w: () => tools("translate"),
          e: () => tools("rotate"),
          r: () => tools("scale"),
          p: enterPlay,
          f: () => viewport.focus(),
          g: () => button("grid").click(),
          home: () => viewport.reset(),
          delete: remove,
          "/": () => input("search").focus(),
        }
  if (Object.hasOwn(actions, key)) {
    e.preventDefault()
    popup.hidden = true
    actions[key]()
  }
})
render()
el("loading").hidden = true
