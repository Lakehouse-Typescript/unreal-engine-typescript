import assert from "node:assert/strict"
import test from "node:test"
import { Circuit, Race, VehicleDynamics, tyreCompounds, tyreStatus } from "unreal-engine-typescript/racing"

const dt = 1 / 120
const near = (a, b, epsilon = 1e-7) => assert.ok(Math.abs(a - b) < epsilon, a + " vs " + b)
const load = (v) => v.tyres.reduce((sum, t) => sum + t.load, 0)
const travel = { speed: 50, longitudinal: 0, lateral: 0 }

test("compound operating windows, peak grip and wear reflect the selected tyre", () => {
  const grip = [],
    wear = []
  for (const compound of ["soft", "medium", "hard"]) {
    const { minTemp, maxTemp } = tyreCompounds[compound]
    assert.equal(tyreStatus(minTemp - 0.1, compound), "cold")
    assert.equal(tyreStatus(minTemp, compound), "optimal")
    assert.equal(tyreStatus(maxTemp, compound), "optimal")
    assert.equal(tyreStatus(maxTemp + 0.1, compound), "hot")
    const v = new VehicleDynamics({ compound, startingTemperature: 90 })
    grip.push(v.step(dt, { ...travel, lateral: 100 }).lateral)
    for (let i = 0; i < 360; i++) v.step(dt, { ...travel, lateral: 20 })
    wear.push(v.wear)
  }
  assert.ok(grip[0] > grip[1] && grip[1] > grip[2])
  assert.ok(wear[0] > wear[1] && wear[1] > wear[2])
  assert.equal(tyreStatus(85), "optimal")
  assert.throws(() => tyreStatus(NaN), /temperature/)
})

test("the race applies the setup to the player and keeps rivals on medium tyres", () => {
  const track = new Circuit("monza")
  const race = new Race(track, { compound: "soft" })
  assert.equal(race.compound, "soft")
  assert.equal(race.player.vehicle.setup.compound, "soft")
  assert.ok(race.cars.slice(1).every((c) => c.compound === "medium" && c.vehicle.setup.compound === "medium"))
  assert.equal(new Race(track).compound, "medium")
  assert.equal(new Race(track, { mode: "time", compound: "hard" }).player.compound, "hard")
  assert.throws(() => new Race(track, { compound: "slick" }), /compound/)
})

test("static balance, pitch and roll conserve the total load at the four contact patches", () => {
  const v = new VehicleDynamics({
    mass: 1000,
    frontWeight: 0.48,
    wheelbase: 3,
    trackWidth: 2,
    centerOfMassHeight: 0.3,
    downforceCoefficient: 0,
  })
  near(load(v), 9810)
  near(v.tyres[0].load, 9810 * 0.24)
  near(v.tyres[3].load, 9810 * 0.26)
  v.step(dt, { ...travel, longitudinal: -10, lateral: 10 })
  const [fl, fr, rl, rr] = v.tyres.map((t) => t.load)
  near(fl + fr, 9810 * 0.48 + 1000)
  near(fl + rl, 9810 / 2 + 1500)
  assert.ok(fl > fr && rl > rr)
  near(load(v), 9810)
  v.step(dt, { ...travel, longitudinal: 6, lateral: -10 })
  assert.ok(v.tyres[1].load > v.tyres[0].load)
  assert.ok(v.tyres[2].load + v.tyres[3].load > 9810 * 0.52)
  near(load(v), 9810)
})

test("trail braking spends part of the same finite grip budget as cornering", () => {
  const full = (longitudinal) => new VehicleDynamics().step(dt, { ...travel, longitudinal, lateral: 100 })
  const corner = full(0),
    braking = full(-24)
  near(braking.tyreLongitudinal, -24)
  assert.ok(braking.tyreLateral > 0 && braking.tyreLateral < corner.tyreLateral * 0.8)
  near(Math.hypot(braking.tyreLongitudinal, braking.tyreLateral), braking.gripLimit)
  near(braking.gripUsed, 1)
  assert.ok(braking.slip > 0)
  const v = new VehicleDynamics()
  for (let i = 0; i < 600; i++) {
    const f = v.step(dt, {
      speed: 10 + i / 8,
      longitudinal: 45 * Math.sin(i / 34),
      lateral: 60 * Math.cos(i / 21),
    })
    assert.ok(Math.hypot(f.tyreLongitudinal, f.tyreLateral) <= f.gripLimit + 1e-8)
    assert.ok(v.tyres.every((t) => t.load >= 0))
    near(load(v), v.setup.mass * 9.81 + v.downforce)
  }
})

test("downforce grows with speed and a wake costs grip even with the same tyre temperature", () => {
  const solve = (speed, wake) => {
    const v = new VehicleDynamics()
    const f = v.step(dt, { speed, wake, longitudinal: 0, lateral: 100 })
    return { v, f }
  }
  const slow = solve(35, 0),
    fast = solve(70, 0),
    draft = solve(70, 1)
  near(fast.v.downforce, 4 * slow.v.downforce)
  assert.ok(draft.v.downforce < fast.v.downforce)
  assert.ok(draft.f.lateral > slow.f.lateral && draft.f.lateral < fast.f.lateral)
  near(load(draft.v), draft.v.setup.mass * 9.81 + draft.v.downforce)
})

test("grade and banking change acceleration with the signed road slope", () => {
  const v = new VehicleDynamics()
  const incline = v.step(dt, { ...travel, grade: 0.1, bank: 0.08 })
  const descent = v.step(dt, { ...travel, grade: -0.1, bank: -0.08 })
  near(incline.longitudinal, -0.981 / Math.hypot(1, 0.1))
  near(incline.lateral, (-9.81 * Math.sin(0.08)) / Math.hypot(1, 0.1))
  near(incline.longitudinal, -descent.longitudinal)
  near(incline.lateral, -descent.lateral)
  near(incline.gripUsed, 0)
})

test("the outside tyres heat and wear faster, cooling at rest retains wear, and excess heat reduces grip", () => {
  const v = new VehicleDynamics()
  const loaded = { ...travel, longitudinal: -8, lateral: 25 }
  for (let i = 0; i < 1200; i++) v.step(dt, loaded)
  const [fl, fr] = v.tyres
  assert.ok(fl.temperature > fr.temperature && fl.wear > fr.wear)
  assert.ok(v.temperature > v.setup.startingTemperature && v.wear > 0)
  const hot = v.temperature,
    worn = v.wear
  v.resetLoads()
  assert.equal(v.temperature, hot)
  assert.equal(v.wear, worn)
  for (let i = 0; i < 1200; i++) v.step(dt, { ...travel, speed: 0 })
  assert.ok(v.temperature < hot)
  assert.equal(v.wear, worn)
  const limit = (startingTemperature) =>
    new VehicleDynamics({ startingTemperature }).step(dt, travel).gripLimit
  assert.ok(limit(40) < limit(90) && limit(145) < limit(90))
  const used = new VehicleDynamics()
  for (const t of used.tyres) t.wear = 0.9
  assert.ok(used.step(dt, travel).gripLimit < limit(90) * 0.85)
})

test("wheelspin, a rough verge and individual kerbs affect traction and feedback", () => {
  const uncontrolled = new VehicleDynamics()
  const controlled = new VehicleDynamics()
  const launch = { speed: 10, longitudinal: 25, lateral: 0 }
  const spin = uncontrolled.step(dt, launch)
  const clean = controlled.step(dt, { ...launch, tractionControl: true })
  assert.ok(spin.spin > 0 && spin.longitudinal < clean.longitudinal)
  assert.equal(clean.spin, 0)
  const kerb = new VehicleDynamics(),
    road = new VehicleDynamics(),
    slow = new VehicleDynamics()
  for (let i = 0; i < 30; i++) {
    kerb.step(dt, { ...travel, kerb: [1, 0, 0, 0] })
    slow.step(dt, { ...travel, kerb: 1, speed: 5 })
    road.step(dt, travel)
  }
  assert.equal(kerb.kerb, 1)
  assert.ok(kerb.tyres[0].grip < kerb.tyres[1].grip)
  assert.ok(kerb.roadFeedback > slow.roadFeedback && slow.roadFeedback > road.roadFeedback)
  assert.ok(kerb.step(dt, { ...travel, surface: 1 }).gripLimit < road.step(dt, travel).gripLimit * 0.6)
})

test("invalid contact inputs leave the last valid tyre state intact", () => {
  assert.throws(() => new VehicleDynamics({ mass: 0 }), /mass/)
  assert.throws(() => new VehicleDynamics({ frontWeight: 1 }), /weight/)
  assert.throws(() => new VehicleDynamics({ trackWidth: NaN }), /trackWidth/)
  const v = new VehicleDynamics()
  const before = structuredClone(v.tyres)
  assert.throws(() => v.step(0, travel), /seconds/)
  for (const bad of [
    { speed: Infinity },
    { lateral: NaN },
    { bank: 2 },
    { grade: NaN },
    { surface: -1 },
    { wake: 1.2 },
    { kerb: [0, 1] },
    { kerb: [1, 0, 0, 2] },
  ])
    assert.throws(() => v.step(dt, { ...travel, ...bad }), RangeError)
  assert.deepEqual(v.tyres, before)
})

for (const layout of ["monaco", "monza"]) {
  test(layout + " reads the painted kerb under the right wheels and feeds the suspension", () => {
    const track = new Circuit(layout)
    const crown = track.halfWidth + track.kerbWidth / 2
    let d = 0
    while (d < track.length && [d - 2, d, d + 2, d + 4].some((s) => track.kerb(s, crown) < 0.85)) d++
    assert.ok(d < track.length)
    const race = new Race(track, { mode: "time", assist: false })
    const car = race.player
    Object.assign(car, { distance: d, speed: 15, offset: crown - 0.82 })
    race.step(12)
    assert.ok(car.kerb > 0.7 && car.roadFeedback > 0.2)
    assert.ok(car.suspension.roll > 0.01)
    assert.ok(car.tyres[1].grip < car.tyres[0].grip)
    near(car.actor.location[2], track.sample(car.distance, car.offset).y * 100)
  })

  test(layout + " applies wheel contacts to players and rivals on a deterministic fixed clock", () => {
    const track = new Circuit(layout)
    const a = new Race(track),
      b = new Race(track)
    for (const race of [a, b]) race.input.throttle = 1
    a.advance(6)
    b.step(720)
    for (const [i, car] of a.cars.entries()) {
      const other = b.cars[i]
      assert.deepEqual(car.tyres, other.tyres)
      assert.equal(car.roadFeedback, other.roadFeedback)
      assert.equal(car.suspension.heave, other.suspension.heave)
      assert.ok(car.tyreWear > 0 && car.tyreTemp !== 83)
      assert.ok(car.downforce > 0 && car.gripUsed > 0)
      assert.ok(car.tyres.every((t) => Number.isFinite(t.load) && t.load >= 0))
    }
    const p = a.player,
      wear = p.tyreWear,
      temperature = p.tyreTemp
    a.recover()
    assert.equal(p.tyreWear, wear)
    assert.equal(p.tyreTemp, temperature)
    assert.equal(p.suspension.heave, 0)
    assert.equal(p.roadFeedback, 0)
  })
}
