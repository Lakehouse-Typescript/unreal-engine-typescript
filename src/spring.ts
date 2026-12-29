/** Exact response to a target held constant for a timestep, in any consistent distance units. */
export class DampedSpring {
  value = 0
  velocity = 0
  private readonly omega: number
  constructor(
    readonly frequency = 5,
    readonly dampingRatio = 0.8,
  ) {
    if (!Number.isFinite(frequency) || frequency <= 0 || frequency > 1e6)
      throw new RangeError("Use a positive spring frequency in Hz up to 1 MHz")
    if (!Number.isFinite(dampingRatio) || dampingRatio < 0 || dampingRatio > 1000)
      throw new RangeError("Use a damping ratio between 0 and 1000")
    this.omega = 2 * Math.PI * frequency
  }
  reset(value = 0) {
    if (!Number.isFinite(value)) throw new RangeError("Use a finite spring position")
    this.value = value
    this.velocity = 0
  }
  step(dt: number, target: number) {
    if (!Number.isFinite(dt) || dt < 0 || !Number.isFinite(target))
      throw new RangeError("Use a finite target and a nonnegative timestep in seconds")
    if (!dt) return this.value
    // Solve x'' + 2ζω x' + ω² x = 0 in coordinates relative to the target.
    const w = this.omega,
      z = this.dampingRatio,
      decay = z * w
    let c: number, s: number
    if (z > 1) {
      const root = Math.sqrt(z * z - 1)
      const slow = Math.exp((-w / (z + root)) * dt)
      const fast = Math.exp(-w * (z + root) * dt)
      c = 0.5 * (slow + fast)
      s = (slow - fast) / (2 * w * root)
    } else {
      const envelope = Math.exp(-decay * dt)
      const wd = w * Math.sqrt(1 - z * z)
      c = envelope * Math.cos(wd * dt)
      s = envelope * (wd ? Math.sin(wd * dt) / wd : dt)
    }
    const x = this.value - target,
      v = this.velocity
    this.value = target + x * c + (v + decay * x) * s
    this.velocity = v * c - (decay * v + w * w * x) * s
    return this.value
  }
}
