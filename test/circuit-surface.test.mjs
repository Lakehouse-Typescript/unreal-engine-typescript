import { test } from "node:test"
import assert from "node:assert/strict"
import { Circuit, PeriodicSpline } from "unreal-engine-typescript/racing"
import { roadSection } from "../dist/circuit-surface.js"

const near = (a, b, epsilon = 1e-9) => assert.ok(Math.abs(a - b) < epsilon, `${a} vs ${b}`)

test("uneven periodic knots preserve extrema, values and tangent through the seam", () => {
  const knots = [
    [1, 2],
    [3, 6],
    [7.5, 8],
    [11, -1],
  ]
  const spline = new PeriodicSpline(12, knots)
  for (const [x, y] of knots) {
    near(spline.sample(x - 36).value, y)
    near(spline.sample(x - 1e-7).slope, spline.sample(x + 1e-7).slope, 1e-6)
  }
  for (let i = -120; i <= 360; i++) {
    const x = i / 10
    const { value, slope } = spline.sample(x)
    assert.ok(value >= -1 && value <= 8)
    near(slope, (spline.sample(x + 1e-6).value - spline.sample(x - 1e-6).value) / 2e-6, 2e-6)
  }
  near(spline.sample(0).slope, spline.sample(12).slope)
  assert.ok(spline.sample(0).slope > 0)
  assert.throws(() => spline.sample(Infinity), RangeError)
  for (const [period, points] of [
    [0, knots],
    [11, knots],
    [12, []],
    [12, [...knots, [11, 1]]],
    [12, [...knots, [11.5, NaN]]],
  ])
    assert.throws(() => new PeriodicSpline(period, points), RangeError)
})

for (const [layout, peak, elevation, bend] of [
  ["monaco", 912, 42, 850],
  ["monza", 2567, 12.8, 2250],
]) {
  const track = new Circuit(layout)
  test(layout + " banking, grade and height agree at both edges of the road", () => {
    near(track.sample(peak).y, elevation)
    near(track.sample(peak).grade, 0)
    assert.ok(Math.abs(track.sample(bend).bank) > 0.02)
    for (let s = 0; s < track.length; s += 3.5) {
      const p = track.sample(s)
      assert.ok(p.y >= 0 && p.y <= elevation && Math.abs(p.grade) <= 0.1)
      for (const u of [-track.barrier, track.barrier]) {
        const edge = track.sample(s, u)
        near(edge.y, p.y + u * Math.tan(p.bank))
        near(edge.grade, (track.sample(s + 1e-4, u).y - track.sample(s - 1e-4, u).y) / 2e-4, 1e-6)
        assert.ok(edge.y >= 0 && Math.abs(edge.bank) < 0.08)
      }
    }
  })

  test(layout + " painted kerbs meet the contact surface across every section", () => {
    const crest = track.halfWidth + track.kerbWidth / 2
    near(track.kerb(bend, crest), 1)
    near(track.kerb(bend - track.length, -crest), 1)
    near(track.kerb(bend, crest - track.kerbWidth / 4), 0.5)
    near(track.kerb(0, crest), 0)
    near(track.kerb(bend, track.halfWidth), 0)
    near(track.kerb(bend, track.halfWidth + track.kerbWidth), 0)
    assert.throws(() => track.kerb(NaN, crest), RangeError)
    for (let i = 0; i < track.sections; i++) {
      const { s, t, strips } = roadSection(track, i)
      let edge = -track.barrier - 0.5
      for (const { left, right, heights } of strips.sort((a, b) => a.left - b.left)) {
        near(left, edge)
        near(heights[0], track.kerb(s, left) * track.kerbHeight)
        near(heights[1], track.kerb(s, right) * track.kerbHeight)
        near(heights[2], track.kerb(t, right) * track.kerbHeight)
        near(heights[3], track.kerb(t, left) * track.kerbHeight)
        edge = right
      }
      near(edge, track.barrier + 0.5)
    }
  })
}
