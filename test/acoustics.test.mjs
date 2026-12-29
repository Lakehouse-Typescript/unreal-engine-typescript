import assert from "node:assert/strict"
import test from "node:test"
import { engineAcoustics, roadAcoustics, rivalAcoustics, tunnelMix } from "unreal-engine-typescript/racing"

const source = (x, y, speed = 0, yaw = 0) => ({ speed, actor: { location: [x * 100, y * 100, 0], yaw } })
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, actual + " vs " + expected)

test("the V6 fires six times in two revolutions and load brightens its exhaust", () => {
  const coast = { rpm: 12000, throttle: 0, brake: 0, ersPower: 0 }
  const closed = engineAcoustics(coast)
  const full = engineAcoustics({ ...coast, throttle: 1, ersPower: 340 })
  assert.equal(full.cycleHz, 100)
  assert.equal(full.firingHz, 600)
  assert.equal(full.firingHz, closed.firingHz)
  assert.ok(full.exhaustHz > closed.exhaustHz)
  assert.ok(full.whine > closed.whine)
  assert.ok(engineAcoustics({ ...coast, ersPower: -300 }).whine > 0)
  assert.equal(full.limiter, 0)
  assert.equal(engineAcoustics({ ...coast, rpm: 13000, throttle: 1 }).limiter, 1)
  assert.equal(engineAcoustics({ ...coast, throttle: 1, brake: 1 }).load, 0)
})

test("Doppler depends on both velocities along the sightline, independent of gear or lap", () => {
  const listener = source(0, 0, 30)
  near(rivalAcoustics(listener, source(8, 0, 30)).doppler, 1)
  const approach = rivalAcoustics(listener, source(-12, 0, 60))
  const retreat = rivalAcoustics(listener, source(12, 0, 60))
  near(approach.doppler, (343 - 30) / (343 - 60))
  near(retreat.doppler, (343 + 30) / (343 + 60))
  near(rivalAcoustics(listener, source(8, 0, 60, 180)).doppler, (343 + 30) / (343 - 60))
  near(rivalAcoustics(listener, source(0, 8, 60)).doppler, 1)
})

test("passing traffic pans relative to the listener and attenuates across the audible radius", () => {
  const p = source(0, 0, 30, 90)
  const left = rivalAcoustics(p, source(3, 0))
  const right = rivalAcoustics(p, source(-3, 0))
  near(left.distance, 3)
  assert.ok(left.pan < -0.8)
  near(left.pan, -right.pan)
  assert.ok(left.gain > rivalAcoustics(p, source(30, 0)).gain)
  assert.equal(rivalAcoustics(p, source(95, 0)).gain, 0)
  const overlap = rivalAcoustics(p, p)
  near(overlap.pan, 0)
  near(overlap.doppler, 1)
  assert.ok(Number.isFinite(overlap.gain))
})

test("stationary tires are silent, kerb frequency follows speed and a tow reduces wind", () => {
  const contact = { speed: 42, skid: 0.56, kerb: 0.73, offset: -4.9, roadFeedback: 0.84, slipstream: 0 }
  const rolling = roadAcoustics(contact)
  const stopped = roadAcoustics({ ...contact, speed: 0 })
  for (const key of ["wind", "road", "skid", "kerb", "kerbHz"]) assert.equal(stopped[key], 0)
  near(rolling.kerbHz, 100)
  near(roadAcoustics({ ...contact, speed: 84 }).kerbHz, 2 * rolling.kerbHz)
  assert.ok(rolling.pan < 0)
  assert.ok(roadAcoustics({ ...contact, slipstream: 1 }).wind < rolling.wind)
  assert.equal(roadAcoustics({ ...contact, kerb: 0 }).kerb, 0)
})

test("reflections ramp smoothly at Monaco's tunnel and repeat across the start line", () => {
  const track = { layout: "monaco", length: 3337 }
  for (const lap of [-1, 0, 1, 2]) {
    const mix = (d) => tunnelMix(track, d + lap * track.length)
    assert.equal(mix(1470), 0)
    near(mix(1490), 0.5)
    assert.equal(mix(1630), 1)
    near(mix(1800), 0.5)
    assert.equal(mix(1810), 0)
  }
  assert.equal(tunnelMix({ layout: "monza", length: 5793 }, 1650), 0)
})
