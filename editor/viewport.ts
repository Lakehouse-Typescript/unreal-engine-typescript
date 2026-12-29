import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { TransformControls } from "three/addons/controls/TransformControls.js"
import {
  LevelScene,
  toCentimeters,
  type Level,
  type Placement,
  type PhysicsBackend,
  PlayerControls,
} from "../src/index.js"

export type Tool = "select" | "translate" | "rotate" | "scale"
export type View = "Perspective" | "Overhead" | "Front"
export type Shading = "Lit" | "Unlit" | "Wireframe"

export class Viewport {
  readonly camera = new T.PerspectiveCamera(43, 1, 0.05, 245)
  readonly stage: LevelScene
  readonly renderer: T.WebGLRenderer
  private orbit: OrbitControls
  private gizmo: TransformControls
  private grid = new T.GridHelper(80, 80, 0x777076, 0x919499)
  private ring = new T.Mesh(
    new T.RingGeometry(0.978, 1, 96),
    new T.MeshBasicMaterial({ color: 0xf3eeff, side: T.DoubleSide, transparent: true, opacity: 0.97 }),
  )
  private selection?: Placement
  private saved = { position: new T.Vector3(), target: new T.Vector3(), fov: 43 }
  private invalid = true
  private past = 0
  private dragStart?: [number, number]
  private defaultLight = new T.HemisphereLight(0xffffff, 0xffffff, Math.PI)
  private axes = document.getElementById("axes")!
  game?: PlayerControls
  mode: Tool = "select"
  view: View = "Perspective"
  shading: Shading = "Lit"
  snapped = false
  shadows = true
  onSelect = (_id: string) => {}
  onEdit = (_placement: Placement, _commit: boolean) => {}
  onPlayFrame = (_controls: PlayerControls) => {}
  onChange = () => {}
  constructor(
    readonly canvas: HTMLCanvasElement,
    level: Level,
  ) {
    this.stage = new LevelScene(level)
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" })
    this.renderer.setPixelRatio(Math.min(1.75, devicePixelRatio))
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.shadowMap.enabled = true
    this.gizmo = new TransformControls(this.camera, canvas)
    this.gizmo.setColors(0x80d5ab, 0x85b2ff, 0xf78791, 0xffe186)
    this.gizmo.size = 0.82
    this.gizmo.showE = this.gizmo.showXYZE = false
    this.orbit = new OrbitControls(this.camera, canvas)
    this.orbit.minDistance = 1.6
    this.orbit.maxDistance = 93
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.024
    this.orbit.addEventListener("change", () => this.invalidate())
    this.gizmo.addEventListener("change", () => this.invalidate())
    this.gizmo.addEventListener("dragging-changed", (e) => {
      this.orbit.enabled = !e.value
      if (e.value) this.dragStart = undefined
    })
    this.gizmo.addEventListener("objectChange", () => this.change(false))
    this.gizmo.addEventListener("mouseUp", () => this.change(true))
    this.stage.scene.add(this.gizmo.getHelper(), this.grid, this.ring, this.defaultLight)
    this.defaultLight.visible = false
    this.grid.position.y = 0.079
    this.grid.material.transparent = true
    this.grid.material.opacity = 0.48
    this.ring.rotation.x = -Math.PI / 2
    this.ring.visible = this.grid.visible = false
    canvas.addEventListener("pointerdown", (e) => {
      this.dragStart =
        e.button === 0 && !this.gizmo.dragging && !this.game ? [e.clientX, e.clientY] : undefined
    })
    canvas.addEventListener("pointerup", (e) => {
      if (!this.dragStart || this.game) return
      const [x, y] = this.dragStart
      this.dragStart = undefined
      if (Math.hypot(e.clientX - x, e.clientY - y) > 4) return
      const box = canvas.getBoundingClientRect()
      const ray = new T.Raycaster()
      ray.setFromCamera(
        new T.Vector2(((x - box.x) / box.width) * 2 - 1, 1 - ((y - box.y) / box.height) * 2),
        this.camera,
      )
      let hit: T.Object3D | undefined = ray.intersectObjects([...this.stage.objects.values()], true)[0]
        ?.object
      while (hit && !hit.userData.id) hit = hit.parent ?? undefined
      this.onSelect(hit?.userData.id ?? "")
    })
    this.reset()
    new ResizeObserver(() => this.resize()).observe(canvas)
    this.resize()
    requestAnimationFrame(this.frame)
  }
  get target() {
    return toCentimeters(this.orbit.target).map(Math.round)
  }
  get gridVisible() {
    return this.grid.visible
  }
  toggleGrid() {
    this.grid.visible = !this.grid.visible
    this.invalidate()
  }
  toggleSnap() {
    this.snapped = !this.snapped
    this.gizmo.translationSnap = this.snapped ? 0.5 : null
    this.gizmo.rotationSnap = this.snapped ? Math.PI / 12 : null
    this.gizmo.scaleSnap = this.snapped ? 0.1 : null
  }
  private resize() {
    const w = Math.max(1, this.canvas.clientWidth),
      h = Math.max(1, this.canvas.clientHeight)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
    this.invalidate()
  }
  invalidate() {
    this.invalid = true
  }
  reset(view: View = "Perspective") {
    this.view = view
    this.orbit.target.set(0, 1.75, 0)
    const narrow = this.canvas.clientWidth / this.canvas.clientHeight < 0.8
    if (view === "Perspective") this.camera.position.set(6.7, narrow ? 22 : 17.4, narrow ? 37 : 27.3)
    if (view === "Overhead") this.camera.position.set(0, 39, 0.01)
    if (view === "Front") this.camera.position.set(0, 5, 27)
    this.orbit.update()
    this.onChange()
  }
  focus() {
    const obj = this.selection && this.stage.objects.get(this.selection.id)
    if (!obj) return
    const box = new T.Box3().setFromObject(obj)
    const center = box.getCenter(new T.Vector3())
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize()
    const radius = box.getSize(new T.Vector3()).length() / 2
    this.orbit.target.copy(center)
    this.camera.position
      .copy(center)
      .addScaledVector(dir, Math.max(3, (radius * 3) / Math.min(1, this.camera.aspect)))
    this.orbit.update()
    this.invalidate()
  }
  private change(commit: boolean) {
    const a = this.selection,
      o = this.gizmo.object
    if (!a || !o) return
    const round = (n: number) => Math.round(n * 1000) / 1000
    const s = [o.scale.x, o.scale.y, o.scale.z].sort(
      (x, y) => Math.abs(y - a.scale) - Math.abs(x - a.scale),
    )[0]
    const scale = T.MathUtils.clamp(round(s), 0.05, 50)
    const loc = toCentimeters(o.position).map((n) => Math.round(n)) as Placement["location"]
    const yaw = round((-2 * Math.atan2(o.quaternion.y, o.quaternion.w) * 180) / Math.PI)
    const next = { ...a }
    if (this.mode === "translate") next.location = loc
    if (this.mode === "rotate") next.yaw = yaw
    if (this.mode === "scale") {
      o.scale.setScalar(scale)
      next.scale = scale
    }
    this.onEdit(next, commit)
  }
  select(a: Placement | undefined, mode: Tool = this.mode) {
    this.gizmo.detach()
    this.selection = a
    this.mode = mode === "scale" && a?.kind === "player" ? "select" : mode
    const obj = a && this.stage.objects.get(a.id)
    this.ring.visible = !!obj && this.mode === "select" && !this.game
    if (obj && this.ring.visible) {
      const size = new T.Box3().setFromObject(obj).getSize(new T.Vector3())
      this.ring.position.copy(obj.position)
      this.ring.position.y += 0.092
      this.ring.scale.setScalar(Math.max(0.52, Math.max(size.x, size.z) * 0.556))
    }
    if (obj && !this.game && this.mode !== "select") {
      this.gizmo.setMode(this.mode)
      this.gizmo.showX = this.gizmo.showZ = this.mode !== "rotate"
      this.gizmo.showY = true
      this.gizmo.showXY = this.gizmo.showYZ = this.gizmo.showXZ = this.mode === "translate"
      this.gizmo.attach(obj)
    }
    this.invalidate()
  }
  shade(shading: Shading) {
    this.shading = shading
    this.defaultLight.visible = shading === "Unlit"
    this.stage.ambient.visible = this.stage.sun.visible = shading !== "Unlit"
    this.renderer.shadowMap.enabled = this.shadows && shading === "Lit"
    this.stage.scene.traverse((o) => {
      if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial)
        o.material.wireframe = shading === "Wireframe"
    })
    this.invalidate()
  }
  play(level: Level, physics?: PhysicsBackend) {
    const game = new PlayerControls(this.canvas, level, physics)
    this.game = game
    this.saved.position.copy(this.camera.position)
    this.saved.target.copy(this.orbit.target)
    this.saved.fov = this.camera.fov
    this.orbit.enabled = false
    this.gizmo.detach()
    this.gizmo.enabled = false
    this.ring.visible = false
    this.grid.material.visible = false
    this.camera.fov = 58
    this.camera.updateProjectionMatrix()
    this.past = performance.now()
    this.canvas.focus()
  }
  stop() {
    this.game?.dispose()
    this.game = undefined
    this.orbit.enabled = true
    this.gizmo.enabled = true
    this.grid.material.visible = true
    this.camera.fov = this.saved.fov
    this.camera.position.copy(this.saved.position)
    this.orbit.target.copy(this.saved.target)
    this.camera.updateProjectionMatrix()
    this.orbit.update()
    this.invalidate()
  }
  private compass() {
    const q = this.camera.quaternion.clone().invert()
    const axes = [
      ["X", 0, 0, -1, "#f68781"],
      ["Y", 1, 0, 0, "#a6e078"],
      ["Z", 0, 1, 0, "#87b4ff"],
    ] as const
    const markers = axes
      .flatMap(([label, x, y, z, c]) =>
        [-1, 1].map((s) => {
          const p = new T.Vector3(x, y, z).multiplyScalar(s).applyQuaternion(q)
          return { depth: p.z, x: 43 + p.x * 28, y: 43 - p.y * 28, label: s > 0 ? label : "", color: c }
        }),
      )
      .sort((a, b) => a.depth - b.depth)
    this.axes.innerHTML =
      markers
        .map(
          (p) =>
            '<line x1="43" y1="43" x2="' +
            p.x +
            '" y2="' +
            p.y +
            '" stroke="' +
            p.color +
            '" stroke-width="2" opacity="' +
            (p.label ? 1 : 0.68) +
            '"/>',
        )
        .join("") +
      markers
        .map(
          (p) =>
            '<circle cx="' +
            p.x +
            '" cy="' +
            p.y +
            '" r="' +
            (p.label ? 8 : 4) +
            '" fill="' +
            p.color +
            '"/><text x="' +
            p.x +
            '" y="' +
            (p.y + 3.3) +
            '" fill="#151825" font-size="9.5" font-weight="700" text-anchor="middle">' +
            p.label +
            "</text>",
        )
        .join("")
  }
  private frame = (now: number) => {
    if (this.game) {
      this.game.update(Math.min(0.15, Math.max(0, (now - this.past) / 1000)), this.camera, this.stage)
      this.onPlayFrame(this.game)
      this.past = now
    } else if (this.invalid) this.compass()
    if (this.invalid || this.game) {
      this.renderer.render(this.stage.scene, this.camera)
      this.invalid = false
    }
    requestAnimationFrame(this.frame)
  }
}
