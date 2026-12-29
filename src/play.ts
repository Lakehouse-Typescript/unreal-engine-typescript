import type { PhysicsBackend } from "./dynamics.js"
import { PCFShadowMap, PerspectiveCamera, WebGLRenderer } from "three"
import { LevelScene, followPlayer } from "./scene.js"
import { Session } from "./session.js"
import type { Level } from "./level.js"

/** Keyboard, touch and drag-to-look controller. Coordinates are relative to the camera. */
export class PlayerControls {
  readonly session: Session
  heading: number
  pitch = 17
  range = 4.45
  stick = { x: 0, y: 0 }
  private keys = new Set<string>()
  private controller = new AbortController()
  constructor(canvas: HTMLCanvasElement, level: Level, physics?: PhysicsBackend) {
    this.session = new Session(level, physics)
    this.heading = this.session.player.yaw
    const signal = this.controller.signal
    const keys = this.keys
    const controls = new Set([
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "KeyW",
      "KeyA",
      "KeyS",
      "KeyD",
      "Space",
      "KeyE",
      "ShiftLeft",
      "ShiftRight",
    ])
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || !controls.has(e.code)) return
        e.preventDefault()
        if (!e.repeat && e.code === "Space") this.session.input.jump = true
        if (!e.repeat && e.code === "KeyE") this.session.input.interact = true
        keys.add(e.code)
      },
      { signal },
    )
    window.addEventListener("keyup", (e) => keys.delete(e.code), { signal })
    window.addEventListener(
      "blur",
      () => {
        keys.clear()
        this.stick.x = this.stick.y = 0
      },
      { signal },
    )
    let drag: { x: number; y: number; id: number } | undefined
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (drag) return
        drag = { x: e.clientX, y: e.clientY, id: e.pointerId }
        canvas.setPointerCapture(e.pointerId)
      },
      { signal },
    )
    canvas.addEventListener(
      "lostpointercapture",
      (e) => {
        if (drag?.id === e.pointerId) drag = undefined
      },
      { signal },
    )
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (!drag || e.pointerId !== drag.id) return
        this.heading += (e.clientX - drag.x) * 0.32
        this.pitch = Math.max(-5, Math.min(72, this.pitch + (e.clientY - drag.y) * 0.23))
        drag.x = e.clientX
        drag.y = e.clientY
      },
      { signal },
    )
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault()
        this.range = Math.max(2, Math.min(8, this.range + e.deltaY * 0.004))
      },
      { passive: false, signal },
    )
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal })
  }
  update(seconds: number, camera: PerspectiveCamera, stage: LevelScene) {
    const down = (a: string, b: string) => Number(this.keys.has(a) || this.keys.has(b))
    const s = this.session
    s.input.forward = down("KeyW", "ArrowUp") - down("KeyS", "ArrowDown") - this.stick.y
    s.input.right = down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft") + this.stick.x
    s.input.heading = this.heading
    s.input.sprint = !!down("ShiftLeft", "ShiftRight")
    s.world.advance(seconds)
    stage.present(s)
    const distance = followPlayer(camera, s, this.heading, this.pitch, this.range)
    const obj = stage.objects.get(s.player.id)
    if (obj) obj.visible = distance > 0.85
  }
  dispose() {
    this.controller.abort()
  }
}

/** Start a standalone game. The caller owns the canvas and calls stop() on teardown. */
export function play(level: Level, canvas: HTMLCanvasElement, physics?: PhysicsBackend) {
  const original = {
    width: canvas.getAttribute("width"),
    height: canvas.getAttribute("height"),
    cssWidth: canvas.style.width,
    cssHeight: canvas.style.height,
    w: canvas.clientWidth,
    h: canvas.clientHeight,
  }
  const stage = new LevelScene(level)
  const controls = new PlayerControls(canvas, level, physics)
  const camera = new PerspectiveCamera(58, 1, 0.035, 240)
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  // The backing store also sets the intrinsic size of a canvas with no CSS dimensions.
  // Stabilize only those axes, so CSS percentages keep following the host layout.
  if (original.w && canvas.clientWidth !== original.w) canvas.style.width = original.w + "px"
  if (original.h && canvas.clientHeight !== original.h) canvas.style.height = original.h + "px"
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const previousTouchAction = canvas.style.touchAction
  canvas.style.touchAction = "none"
  function resize() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  let then = performance.now()
  renderer.setAnimationLoop((time) => {
    controls.update(Math.max(0, Math.min(0.12, (time - then) / 1000)), camera, stage)
    renderer.render(stage.scene, camera)
    then = time
  })
  return {
    session: controls.session,
    stage,
    controls,
    camera,
    stop() {
      observer.disconnect()
      renderer.setAnimationLoop(null)
      controls.dispose()
      stage.dispose()
      renderer.dispose()
      canvas.style.touchAction = previousTouchAction
      canvas.style.width = original.cssWidth
      canvas.style.height = original.cssHeight
      for (const key of ["width", "height"] as const) {
        const value = original[key]
        if (value === null) canvas.removeAttribute(key)
        else canvas.setAttribute(key, value)
      }
    },
  }
}
