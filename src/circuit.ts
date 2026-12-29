import { monaco, monza } from "./circuit-data.js"
import { profiles } from "./circuit-profiles.js"

export type Layout = "monaco" | "monza"
export interface RoadPoint {
  /** Three.js coordinates in meters. Positive offsets point toward the right-hand verge. */
  x: number
  y: number
  z: number
  /** Radians clockwise from north (-Z). */
  heading: number
  /** Vertical change per centerline meter at the sampled offset. */
  grade: number
  /** Banking in radians. A positive angle raises the right edge. */
  bank: number
  /** Signed change in heading per meter, positive on right turns. */
  curvature: number
}

function angle(a: number, b: number) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a))
}

// Sample the closed polyline uniformly before smoothing. The survey has both 4 m
// bends and 760 m straights, so smoothing the raw vertices would cut the chicanes.
function uniform(path: number[][], count: number) {
  let total = 0
  const arc = path.map(([x, z], i) => {
    const next = path[(i + 1) % path.length]
    total += Math.hypot(next[0] - x, next[1] - z)
    return total
  })
  let j = 0
  const points = Array.from({ length: count }, (_, i) => {
    const d = (i * total) / count
    while (d > arc[j]) j++
    const f = (arc[j] - d) / (arc[j] - (arc[j - 1] ?? 0))
    const next = path[(j + 1) % path.length]
    return [path[j][0] * f + next[0] * (1 - f), path[j][1] * f + next[1] * (1 - f)]
  })
  return { points, total }
}

/** Closed, arc-length parameterized street and park circuits. */
export class Circuit {
  readonly halfWidth: number
  readonly barrier: number
  readonly length: number
  readonly layout: Layout
  readonly name: "Monaco" | "Monza"
  readonly kerbWidth = 0.83
  readonly kerbHeight = 0.042
  /** Number of equal-length pavement sections around the lap. */
  readonly sections: number
  private readonly points: Omit<RoadPoint, "y" | "grade" | "bank">[]
  private readonly profile: ReturnType<typeof profiles>
  private readonly kerbs: Uint8Array
  constructor(layout: Layout = "monaco") {
    if (layout !== "monaco" && layout !== "monza") throw new RangeError("Choose monaco or monza")
    this.layout = layout
    const city = layout === "monaco"
    this.name = city ? "Monaco" : "Monza"
    this.halfWidth = city ? 5.65 : 7.5
    this.barrier = city ? 7.1 : 11.5
    this.length = city ? 3337 : 5793
    this.profile = profiles(layout, this.length)
    this.sections = Math.ceil(this.length / 2.45)
    const n = this.length * 2
    const raw = uniform(city ? monaco : monza, n).points
    const radius = city ? 12 : 18
    const kernel = Array.from({ length: radius * 2 + 1 }, (_, j) =>
      Math.exp(-0.5 * ((j - radius) / (radius / 2.8)) ** 2),
    )
    const sum = kernel.reduce((a, b) => a + b)
    const smooth = raw.map((_, i) => {
      let x = 0,
        z = 0
      for (let j = 0; j < kernel.length; j++) {
        const point = raw[(i + j - radius + n) % n]
        x += point[0] * kernel[j]
        z += point[1] * kernel[j]
      }
      return [x / sum, z / sum]
    })
    const { points: centers, total } = uniform(smooth, n)
    const get = (i: number) => centers[(i + n) % n]
    const headings = centers.map((_, i) => {
      const a = get(i - 3),
        b = get(i + 3)
      return Math.atan2(b[0] - a[0], a[1] - b[1])
    })
    this.points = centers.map(([x, z], i) => ({
      x: ((x - centers[0][0]) * this.length) / total,
      z: ((z - centers[0][1]) * this.length) / total,
      heading: headings[i],
      curvature: angle(headings[(i - 9 + n) % n], headings[(i + 9) % n]) / 9,
    }))
    // Keep one shared mask for the physics, asphalt renderer and replay.
    this.kerbs = Uint8Array.from({ length: this.sections }, (_, i) => {
      const s = (i * this.length) / this.sections
      return this.profile.kerbs.some(([start, end]) => s >= start && s <= end) ? 1 : 0
    })
  }

  /** Normalized height of the triangular kerb, separate from the paved surface. */
  kerb(distance: number, offset: number): number {
    if (!Number.isFinite(distance) || !Number.isFinite(offset))
      throw new RangeError("Use finite track coordinates")
    const across = (Math.abs(offset) - this.halfWidth) / this.kerbWidth
    if (across <= 0 || Math.abs(offset) >= this.halfWidth + this.kerbWidth) return 0
    const u = ((((distance % this.length) + this.length) % this.length) * this.sections) / this.length
    const i = Math.floor(u),
      f = u - i
    const a = this.kerbs[i % this.sections],
      b = this.kerbs[(i + 1) % this.sections]
    return (1 - Math.abs(2 * across - 1)) * (a + (b - a) * f)
  }

  sample(distance: number, offset = 0): RoadPoint {
    if (!Number.isFinite(distance) || !Number.isFinite(offset))
      throw new RangeError("Use finite track coordinates")
    const n = this.points.length
    const u = ((((distance % this.length) + this.length) % this.length) * n) / this.length
    const i = Math.floor(u),
      f = u - i
    const a = this.points[i % n],
      b = this.points[(i + 1) % n]
    const heading = a.heading + angle(a.heading, b.heading) * f
    const height = this.profile.elevation.sample(distance)
    const bank = this.profile.bank.sample(distance)
    const crossSlope = Math.tan(bank.value)
    return {
      x: a.x + (b.x - a.x) * f + offset * Math.cos(heading),
      y: height.value + offset * crossSlope,
      grade: height.slope + offset * bank.slope * (1 + crossSlope * crossSlope),
      bank: bank.value,
      z: a.z + (b.z - a.z) * f + offset * Math.sin(heading),
      heading,
      curvature: a.curvature + (b.curvature - a.curvature) * f,
    }
  }
}
