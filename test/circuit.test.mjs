import { test } from "node:test"
import assert from "node:assert/strict"
import { Circuit } from "unreal-engine-typescript/racing"
for (const [id, length] of [
  ["monaco", 3337],
  ["monza", 5793],
]) {
  test(id + " is continuous across the grid, seams, half-meter steps and signed lateral offsets", () => {
    const track = new Circuit(id)
    assert.equal(track.layout, id)
    assert.equal(track.length, length)
    assert.deepEqual(track.sample(-2), track.sample(2 * length - 2))
    assert.deepEqual(track.sample(length), track.sample(0))
    let prev = track.sample(0)
    for (let step = 1; step <= 2 * length; step++) {
      const p = track.sample(step / 2)
      const edge = track.sample(step / 2, track.halfWidth)
      assert.ok(Math.abs(Math.hypot(p.x - prev.x, p.z - prev.z) - 0.5) < 0.005)
      assert.ok(
        Math.abs(
          (edge.x - p.x) * Math.cos(p.heading) + (edge.z - p.z) * Math.sin(p.heading) - track.halfWidth,
        ) < 1e-9,
      )
      assert.ok(Number.isFinite(p.curvature) && Math.abs(p.curvature) < 0.14)
      prev = p
    }
    assert.throws(() => track.sample(NaN), RangeError)
    assert.throws(() => track.sample(1, Infinity), RangeError)
  })
}
test("selecting an unknown circuit reports the supported courses", () => {
  assert.throws(() => new Circuit("any"), /monaco.*monza/)
})
