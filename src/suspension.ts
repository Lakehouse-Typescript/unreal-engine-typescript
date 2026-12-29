import { DampedSpring } from "./spring.js"

export interface SuspensionRoad {
  readonly kerbHeight: number
  kerb(distance: number, offset: number): number
  sample(
    distance: number,
    offset: number,
  ): {
    y: number
    grade: number
    bank: number
    curvature: number
  }
}

export interface SuspensionOptions {
  /** Vehicle mass in kilograms and static fraction on the front axle. */
  mass?: number
  frontWeight?: number
  /** Axle spacing and individual track widths in metres. */
  wheelbase?: number
  frontTrack?: number
  rearTrack?: number
  /** Vertical stiffness at the wheel in N/m. */
  wheelRate?: number
  dampingRatio?: number
}

const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v))

/** A four-corner sprung platform. Angles are relative to the road tangent in radians. */
export class Suspension {
  readonly wheelbase: number
  readonly frontTrack: number
  readonly rearTrack: number
  private readonly springs: DampedSpring[]
  private readonly wheelRate: number
  private readonly rest: number[]
  /** Contact height above the tangent plane, front left, front right, rear left, rear right. */
  readonly contact = new Float64Array(4)
  readonly kerbs: [number, number, number, number] = [0, 0, 0, 0]
  heave = 0
  /** Positive when the nose rises. */
  pitch = 0
  /** Positive when the right side rises. */
  roll = 0

  constructor(options: SuspensionOptions = {}) {
    const { mass = 805, frontWeight = 0.46, dampingRatio = 0.74 } = options
    this.wheelbase = options.wheelbase ?? 3.514
    this.frontTrack = options.frontTrack ?? 1.674
    this.rearTrack = options.rearTrack ?? 1.594
    this.wheelRate = options.wheelRate ?? 265000
    for (const n of [mass, this.wheelbase, this.frontTrack, this.rearTrack, this.wheelRate])
      if (!Number.isFinite(n) || n <= 0)
        throw new RangeError("Use positive finite dimensions, mass and wheel rate")
    if (!(frontWeight > 0 && frontWeight < 1))
      throw new RangeError("Front weight must be between zero and one")
    const front = (mass * frontWeight) / 2,
      rear = (mass * (1 - frontWeight)) / 2
    const masses = [front, front, rear, rear]
    this.rest = masses.map((m) => 9.81 * m)
    this.springs = masses.map(
      (m) => new DampedSpring(Math.sqrt(this.wheelRate / m) / (2 * Math.PI), dampingRatio),
    )
  }
  reset() {
    this.heave = this.pitch = this.roll = 0
    this.contact.fill(0)
    this.kerbs.fill(0)
    for (const spring of this.springs) spring.reset()
  }
  /** Step once per physics tick. Tyre loads include gravity and downforce in newtons. */
  step(
    dt: number,
    tyres: readonly { load: number }[],
    road: SuspensionRoad,
    distance: number,
    offset: number,
    yaw: number,
  ) {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError("Use a nonnegative finite timestep in seconds")
    if (tyres.length !== 4 || tyres.some((t) => !Number.isFinite(t.load) || t.load < 0))
      throw new RangeError("Supply four nonnegative tyre loads")
    if (![distance, offset, yaw].every(Number.isFinite)) throw new RangeError("Use a finite road pose")
    const base = road.sample(distance, offset)
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw)
    const metric = Math.max(0.4, 1 - base.curvature * offset)
    for (let i = 0; i < 4; i++) {
      const x = (i < 2 ? this.frontTrack : this.rearTrack) * (i % 2 ? 0.5 : -0.5)
      const forward = (i < 2 ? 0.5 : -0.5) * this.wheelbase
      const along = forward * cos - x * sin,
        across = forward * sin + x * cos
      const ds = along / metric
      const u = offset + across - 0.5 * base.curvature * ds * along
      // The road frame already supplies grade and bank. Only the residual bends the suspension.
      const tangent = base.y + base.grade * ds + Math.tan(base.bank) * across
      this.kerbs[i] = road.kerb(distance + ds, u)
      const height = road.sample(distance + ds, u).y + road.kerbHeight * this.kerbs[i]
      this.contact[i] = clamp(height - tangent, 0.085)
      const compression = clamp((tyres[i].load - this.rest[i]) / this.wheelRate, 0.032)
      this.springs[i].step(dt, this.contact[i] - compression)
    }
    const [fl, fr, rl, rr] = this.springs
    this.heave = (fl.value + fr.value + rl.value + rr.value) / 4
    this.pitch = Math.atan2(fl.value + fr.value - rl.value - rr.value, 2 * this.wheelbase)
    this.roll = Math.atan(
      0.5 * ((fr.value - fl.value) / this.frontTrack + (rr.value - rl.value) / this.rearTrack),
    )
  }
}
