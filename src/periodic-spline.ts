/**
 * A closed, slope-continuous cubic profile with nonuniform knot spacing.
 * Local extrema stay at their knots, so a crest keeps its authored height.
 */
export class PeriodicSpline {
  private readonly spans: { x: number; width: number; a: number; b: number; c: number; d: number }[]

  constructor(
    readonly length: number,
    knots: readonly (readonly [distance: number, value: number])[],
  ) {
    if (!Number.isFinite(length) || length <= 0) throw new RangeError("Use a positive finite period")
    if (knots.length < 3) throw new RangeError("Supply at least three knots")
    for (const [i, [x, y]] of knots.entries()) {
      if (!Number.isFinite(x) || x < 0 || x >= length || (i && x <= knots[i - 1][0]))
        throw new RangeError("Use increasing knot distances in [0, length)")
      if (!Number.isFinite(y)) throw new RangeError("Use finite knot values")
    }
    const n = knots.length
    const intervals = knots.map(([x, y], i) => {
      const [next, value] = knots[(i + 1) % n]
      const width = i === n - 1 ? length - x + next : next - x
      return { width, slope: (value - y) / width }
    })
    // Shape-preserving Hermite tangents, including the last-to-first interval.
    const tangent = intervals.map((right, i) => {
      const left = intervals[(i + n - 1) % n]
      if (left.slope * right.slope <= 0) return 0
      const a = 2 * right.width + left.width
      const b = right.width + 2 * left.width
      return (a + b) / (a / left.slope + b / right.slope)
    })
    this.spans = knots.map(([x, a], i) => {
      const { width, slope } = intervals[i]
      const b = tangent[i]
      const next = tangent[(i + 1) % n]
      return { x, width, a, b, c: 3 * slope - 2 * b - next, d: b + next - 2 * slope }
    })
  }

  /** Value and first derivative per distance unit, with signed distances wrapping each lap. */
  sample(distance: number): { value: number; slope: number } {
    if (!Number.isFinite(distance)) throw new RangeError("Use a finite distance")
    let x = distance % this.length
    if (x < 0) x += this.length
    if (x < this.spans[0].x) x += this.length
    let lo = 0,
      hi = this.spans.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (this.spans[mid].x <= x) lo = mid
      else hi = mid
    }
    const span = this.spans[lo]
    const dx = x - span.x
    const t = dx / span.width
    return {
      value: span.a + dx * (span.b + t * (span.c + t * span.d)),
      slope: span.b + t * (2 * span.c + 3 * t * span.d),
    }
  }
}
