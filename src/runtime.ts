import {
  diskOverlaps,
  EPS,
  sweepDisk,
  traceBox,
  type Bounds,
  type Contact,
  type Vec3,
} from "./runtime-geometry.js"

export type { Vec3 }

export interface WorldOptions {
  /** Seconds per simulation step. */
  fixedDelta?: number
  /** Acceleration along Z in centimeters per second squared. */
  gravity?: number
  /** Height of the implicit floor. Pass null for a world of explicit platforms. */
  groundZ?: number | null
}

export interface ActorOptions {
  id?: string
  name?: string
  location?: Vec3
  /** Degrees from +X toward +Y. */
  yaw?: number
  scale?: number
  mesh?: string
}

export interface CharacterOptions extends ActorOptions {
  radius?: number
  height?: number
  jumpSpeed?: number
}

export interface DirectionalLightOptions extends ActorOptions {
  intensity?: number
  color?: string
}

export interface BoxOptions {
  /** Local distances from the box center to its faces, in centimeters. */
  halfSize: Vec3
  offset?: Vec3
  trigger?: boolean
  enabled?: boolean
}

export interface TraceHit {
  actor: Actor
  box: BoxComponent
  location: Vec3
  distance: number
  normal: Vec3
}

function finite(n: number, label: string): number {
  if (!Number.isFinite(n)) throw new RangeError(label + " must be finite")
  return n
}

function positive(n: number, label: string): number {
  if (finite(n, label) <= 0) throw new RangeError(label + " must be positive")
  return n
}

function vector(v: Vec3, label: string): Vec3 {
  if (
    !Array.isArray(v) ||
    v.length !== 3 ||
    !Number.isFinite(v[0]) ||
    !Number.isFinite(v[1]) ||
    !Number.isFinite(v[2])
  )
    throw new TypeError(label + " must contain three finite numbers")
  return [...v]
}

type Listener<T> = (event: T) => void

function listen<T>(listeners: Set<Listener<T>>, callback: Listener<T>) {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

const update = Symbol("update")
const finish = Symbol("finish")
const attach = Symbol("attach")
const simulate = Symbol("simulate")
const overlaps = Symbol("overlaps")
const bounds = Symbol("bounds")
const allocateId = Symbol("allocateId")

/** A reusable behavior attached to a single actor. */
export class Component {
  #owner?: Actor
  #started = false
  enabled = true

  get owner(): Actor {
    if (!this.#owner) throw new Error("Attach the component to an actor first")
    return this.#owner
  }

  [attach](actor: Actor): void {
    if (this.#owner) throw new Error("A component already has an owner")
    this.#owner = actor
  }

  beginPlay(): void {}
  tick(_dt: number): void {}
  endPlay(): void {}

  [update](dt: number): void {
    if (!this.enabled) return
    if (!this.#started) {
      this.#started = true
      this.beginPlay()
    }
    if (this.enabled && !this.owner.destroyed) this.tick(dt)
  }

  [finish](): void {
    if (this.#started) this.endPlay()
  }
}

/** An oriented box used either for blocking and traces, or for overlap events. */
export class BoxComponent extends Component {
  readonly halfSize: Vec3
  readonly offset: Vec3
  trigger: boolean
  #enter = new Set<Listener<Character>>()
  #exit = new Set<Listener<Character>>()
  #inside = new Set<Character>()

  constructor(options: BoxOptions) {
    super()
    this.halfSize = vector(options.halfSize, "halfSize")
    this.halfSize.forEach((n) => positive(n, "halfSize"))
    this.offset = vector(options.offset ?? [0, 0, 0], "offset")
    this.enabled = options.enabled ?? true
    this.trigger = options.trigger ?? false
  }

  onEnter(callback: Listener<Character>): () => void {
    return listen(this.#enter, callback)
  }

  onExit(callback: Listener<Character>): () => void {
    return listen(this.#exit, callback)
  }

  [bounds](): Bounds {
    const {
      location: [x, y, z],
      yaw,
      scale,
    } = this.owner
    const radians = (yaw * Math.PI) / 180
    const cos = Math.cos(radians),
      sin = Math.sin(radians)
    const [u, v, w] = this.offset
    const [hx, hy, hz] = this.halfSize
    return {
      x: x + scale * (cos * u - sin * v),
      y: y + scale * (sin * u + cos * v),
      z: z + scale * w,
      hx: hx * scale,
      hy: hy * scale,
      hz: hz * scale,
      cos,
      sin,
    }
  }

  [overlaps](characters: Character[]): void {
    if (!(this.enabled && this.trigger) && !this.#inside.size) return
    const b = this[bounds]()
    const inside = new Set<Character>()
    if (this.trigger && this.enabled) {
      for (const c of characters) {
        if (c === this.owner || c.destroyed) continue
        if (
          c.location[2] < b.z + b.hz &&
          c.location[2] + c.height * c.scale > b.z - b.hz &&
          diskOverlaps(b, c.location, c.radius * c.scale)
        )
          inside.add(c)
      }
    }
    const previous = this.#inside
    this.#inside = inside
    for (const c of previous) {
      if (!inside.has(c)) for (const listener of [...this.#exit]) listener(c)
    }
    for (const c of inside) {
      if (!this.enabled || this.owner.destroyed) break
      if (!previous.has(c) && !c.destroyed) for (const listener of [...this.#enter]) listener(c)
    }
  }
}

/** Base object in a world. A positive yaw turns +X forward toward +Y right. */
export class Actor {
  readonly world: World
  readonly id: string
  name: string
  mesh?: string
  #location: Vec3
  #yaw: number
  #scale: number
  #components: Component[] = []
  #boxes: BoxComponent[] = []
  #listeners = new Set<Listener<number>>()
  #started = false
  #destroyed = false

  constructor(world: World, options: ActorOptions = {}) {
    this.world = world
    this.id = options.id ?? world[allocateId]()
    if (typeof this.id !== "string" || !this.id.trim()) throw new TypeError("Expected a nonempty actor id")
    this.name = options.name ?? this.id
    this.mesh = options.mesh
    this.#location = vector(options.location ?? [0, 0, 0], "location")
    this.#yaw = finite(options.yaw ?? 0, "yaw")
    this.#scale = positive(options.scale ?? 1, "scale")
  }

  get location(): Vec3 {
    return this.#location
  }
  set location(v: Vec3) {
    this.#location = vector(v, "location")
  }
  get yaw(): number {
    return this.#yaw
  }
  set yaw(value: number) {
    this.#yaw = finite(value, "yaw")
  }
  get scale(): number {
    return this.#scale
  }
  set scale(value: number) {
    this.#scale = positive(value, "scale")
  }
  get destroyed(): boolean {
    return this.#destroyed
  }
  get components(): readonly Component[] {
    return this.#components
  }
  get boxes(): readonly BoxComponent[] {
    return this.#boxes
  }

  addComponent<T extends Component>(component: T): T {
    if (this.destroyed) throw new Error("Actor has been destroyed")
    component[attach](this)
    this.#components.push(component)
    if (component instanceof BoxComponent) this.#boxes.push(component)
    return component
  }

  addBox(options: BoxOptions): BoxComponent {
    return this.addComponent(new BoxComponent(options))
  }

  onTick(callback: Listener<number>): () => void {
    return listen(this.#listeners, callback)
  }

  beginPlay(): void {}
  tick(_dt: number): void {}
  endPlay(): void {}

  destroy(): boolean {
    return this.world.destroy(this)
  }

  [update](dt: number): void {
    if (!this.#started) {
      this.#started = true
      this.beginPlay()
    }
    if (this.destroyed) return
    this.tick(dt)
    for (const callback of [...this.#listeners]) {
      if (this.destroyed) return
      callback(dt)
    }
    for (const component of this.#components.slice()) {
      if (this.destroyed) return
      component[update](dt)
    }
  }

  [finish](): void {
    this.#destroyed = true
    for (const component of this.#components) component[finish]()
    if (this.#started) this.endPlay()
    this.#listeners.clear()
  }
}

export class DirectionalLight extends Actor {
  intensity: number
  color: string
  constructor(world: World, options: DirectionalLightOptions = {}) {
    super(world, options)
    this.intensity = finite(options.intensity ?? 1, "intensity")
    if (this.intensity < 0) throw new RangeError("intensity must be nonnegative")
    this.color = options.color ?? "#ffffff"
  }
}

/** A vertical cylinder with a feet origin. Horizontal input is measured in centimeters per call. */
export class Character extends Actor {
  readonly radius: number
  readonly height: number
  jumpSpeed: number
  velocityZ = 0
  #grounded: boolean

  constructor(world: World, options: CharacterOptions = {}) {
    super(world, options)
    this.radius = positive(options.radius ?? 32, "radius")
    this.height = positive(options.height ?? 165, "height")
    this.jumpSpeed = positive(options.jumpSpeed ?? 420, "jumpSpeed")
    this.#grounded = world.groundZ !== null && this.location[2] === world.groundZ
  }

  get grounded(): boolean {
    return this.#grounded
  }

  jump(speed = this.jumpSpeed): boolean {
    positive(speed, "jump speed")
    if (!this.#grounded) return false
    this.#grounded = false
    this.velocityZ = speed
    return true
  }

  moveForward(distance: number): void {
    const a = (this.yaw * Math.PI) / 180
    this.move(Math.cos(a) * distance, Math.sin(a) * distance)
  }

  moveRight(distance: number): void {
    const a = (this.yaw * Math.PI) / 180
    this.move(-Math.sin(a) * distance, Math.cos(a) * distance)
  }

  /** Sweep a world-space displacement, projecting the remainder onto contacting walls. */
  move(dx: number, dy: number): void {
    finite(dx, "dx")
    finite(dy, "dy")
    const radius = this.radius * this.scale
    const foot = this.location[2],
      head = foot + this.height * this.scale
    for (let iteration = 0; iteration < 4 && Math.hypot(dx, dy) > EPS; iteration++) {
      let first: Contact | null = null
      for (const actor of this.world.actors) {
        if (actor === this) continue
        for (const box of actor.boxes) {
          if (!box.enabled || box.trigger) continue
          const b = box[bounds]()
          if (foot >= b.z + b.hz - EPS || head <= b.z - b.hz + EPS) continue
          const hit = sweepDisk(b, this.location, radius, dx, dy)
          if (hit && (!first || first.t > hit.t)) first = hit
        }
      }
      this.location[0] += dx * (first?.t ?? 1)
      this.location[1] += dy * (first?.t ?? 1)
      if (!first) break
      const into = dx * first.nx + dy * first.ny
      dx = (dx - first.nx * into) * (1 - first.t)
      dy = (dy - first.ny * into) * (1 - first.t)
    }
  }

  [simulate](dt: number): void {
    const foot = this.location[2]
    const height = this.height * this.scale
    const radius = this.radius * this.scale
    this.velocityZ += this.world.gravity * dt
    let next = foot + this.velocityZ * dt
    let floor = this.world.groundZ ?? -Infinity
    let ceiling = Infinity
    for (const actor of this.world.actors) {
      if (actor === this) continue
      for (const box of actor.boxes) {
        if (!box.enabled || box.trigger) continue
        const b = box[bounds]()
        if (!diskOverlaps(b, this.location, radius)) continue
        if (foot >= b.z + b.hz - EPS) floor = Math.max(floor, b.z + b.hz)
        if (foot + height <= b.z - b.hz + EPS) ceiling = Math.min(ceiling, b.z - b.hz)
      }
    }
    this.#grounded = next <= floor
    if (this.#grounded) {
      next = floor
      this.velocityZ = 0
    } else if (next + height >= ceiling) {
      next = ceiling - height
      this.velocityZ = 0
    }
    this.location[2] = next
  }
}

/** A deterministic fixed-step simulation. Call step for replay, advance for elapsed wall time. */
export class World {
  readonly fixedDelta: number
  readonly gravity: number
  readonly groundZ: number | null
  #actors: Actor[] = []
  #ids = new Map<string, Actor>()
  #nextId = 1
  #frame = 0
  #remainder = 0
  #running = false

  constructor(options: WorldOptions = {}) {
    this.fixedDelta = positive(options.fixedDelta ?? 1 / 60, "fixedDelta")
    this.gravity = finite(options.gravity ?? -980, "gravity")
    this.groundZ = options.groundZ === null ? null : finite(options.groundZ ?? 0, "groundZ")
  }

  get actors(): readonly Actor[] {
    return this.#actors
  }
  get frame(): number {
    return this.#frame
  }
  get time(): number {
    return this.#frame * this.fixedDelta
  }

  [allocateId](): string {
    let id: string
    do {
      id = "actor-" + this.#nextId++
    } while (this.#ids.has(id))
    return id
  }

  spawn<T extends Actor, A extends unknown[]>(
    type: new (world: World, ...options: A) => T,
    ...options: NoInfer<A>
  ): T {
    const actor = new type(this, ...options)
    if (this.#ids.has(actor.id)) throw new Error("Duplicate actor id: " + actor.id)
    this.#actors.push(actor)
    this.#ids.set(actor.id, actor)
    return actor
  }

  get(id: string): Actor | undefined {
    return this.#ids.get(id)
  }

  destroy(actor: Actor): boolean {
    if (this.get(actor.id) !== actor) return false
    this.#ids.delete(actor.id)
    this.#actors.splice(this.#actors.indexOf(actor), 1)
    actor[finish]()
    return true
  }

  /** Return the closest blocking box on a segment. The implicit floor is excluded. */
  lineTrace(start: Vec3, end: Vec3, ignore?: Actor): TraceHit | null {
    vector(start, "start")
    vector(end, "end")
    const delta: Vec3 = [end[0] - start[0], end[1] - start[1], end[2] - start[2]]
    const length = Math.hypot(...delta)
    if (length <= EPS) return null
    let result: TraceHit | null = null
    for (const actor of this.#actors) {
      if (actor === ignore) continue
      for (const box of actor.boxes) {
        if (!box.enabled || box.trigger) continue
        const hit = traceBox(box[bounds](), start, delta)
        if (!hit || (result && result.distance <= hit.t * length)) continue
        const { t, normal } = hit
        result = {
          actor,
          box,
          normal,
          distance: t * length,
          location: [start[0] + t * delta[0], start[1] + t * delta[1], start[2] + t * delta[2]],
        }
      }
    }
    return result
  }

  step(count = 1): this {
    if (!Number.isSafeInteger(count) || count < 0)
      throw new RangeError("Expected a nonnegative integer step count")
    if (this.#running) throw new Error("World stepping is already in progress")
    this.#running = true
    try {
      for (let i = 0; i < count; i++) {
        this.#frame++
        const actors = this.#actors.slice()
        for (const actor of actors) if (!actor.destroyed) actor[update](this.fixedDelta)
        const characters: Character[] = []
        for (const actor of actors) {
          if (actor instanceof Character && !actor.destroyed) {
            actor[simulate](this.fixedDelta)
            characters.push(actor)
          }
        }
        for (const actor of actors) {
          for (const box of actor.boxes) {
            if (actor.destroyed) break
            box[overlaps](characters)
          }
        }
      }
    } finally {
      this.#running = false
    }
    return this
  }

  advance(seconds: number): number {
    if (finite(seconds, "seconds") < 0) throw new RangeError("seconds must be nonnegative")
    const accumulated = this.#remainder + seconds
    const count = Math.floor(accumulated / this.fixedDelta + 1e-10)
    this.step(count)
    this.#remainder = Math.max(0, accumulated - count * this.fixedDelta)
    return count
  }
}

export { DampedSpring } from "./spring.js"
export { Suspension, type SuspensionOptions, type SuspensionRoad } from "./suspension.js"
export * from "./vehicle.js"
export { PeriodicSpline } from "./periodic-spline.js"

export type { Listener as TriggerListener }
