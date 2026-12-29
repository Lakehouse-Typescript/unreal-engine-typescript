import assert from "node:assert/strict"
import test from "node:test"
import { Circuit, Race } from "unreal-engine-typescript/racing"

const monza = new Circuit("monza")
const monaco = new Circuit("monaco")
const near = (actual, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + " vs " + expected)

function manualStraight() {
  const race = new Race(monza, { mode: "time", assist: false })
  race.player.distance = 100
  race.input.throttle = 1
  return race
}

test("the grid is staggered and the first launch across the line starts lap one", () => {
  const race = new Race(monza)
  assert.equal(race.laps, 3)
  assert.equal(race.assist, true)
  assert.equal(race.difficulty, "sport")
  assert.equal(race.cars.length, 10)
  assert.equal(race.standings[5], race.player)
  assert.equal(race.player.bestLap, null)
  for (const [index, car] of race.standings.entries()) {
    assert.equal(car.distance, -6 - index * 8)
    assert.equal(car.offset, index % 2 === 0 ? -3 : 3)
    assert.equal(car.speed, 0)
    assert.equal(race.cars[car.id], car)
    assert.equal(race.world.get(car.actor.id), car.actor)
  }
  race.input.throttle = 1
  race.advance(4)
  const p = race.player
  assert.ok(p.distance > 0)
  assert.equal(p.lap, 1)
  assert.equal(p.sector, 1)
  assert.deepEqual(p.lapTimes, [])
  assert.deepEqual(p.sectorTimes, [])
  assert.equal(p.lapTime, 4)
  const sample = monza.sample(p.distance, p.offset)
  assert.deepEqual(p.actor.location, [-sample.z * 100, sample.x * 100, sample.y * 100])
  near(p.actor.yaw, ((sample.heading + p.yaw) * 180) / Math.PI)
})

test("fractional render frames replay exactly like fixed steps, even with traffic", () => {
  const a = new Race(monaco)
  const b = new Race(monaco)
  for (const race of [a, b]) Object.assign(race.input, { throttle: 1, boost: true, steer: 0.09 })
  assert.equal(a.advance(1 / 240), 0)
  assert.equal(a.advance(1 / 240), 1)
  for (let i = 0; i < 300; i++) a.advance(1 / 50)
  b.step(721)
  assert.equal(a.time, b.time)
  for (const [i, car] of a.cars.entries()) {
    assert.deepEqual(car.actor.location, b.cars[i].actor.location)
    assert.equal(car.speed, b.cars[i].speed)
    assert.equal(car.energy, b.cars[i].energy)
  }
  assert.throws(() => new Race(monaco, { laps: 0 }), /laps/)
  assert.throws(() => new Race(monaco, { mode: "arcade" }), /mode/)
  assert.throws(() => new Race(monaco, { difficulty: "custom" }), /difficulty/)
  assert.throws(() => a.targetSpeed(NaN), /finite/)
})

test("manual gear selection holds first at the limiter while automatic rivals keep shifting", () => {
  const automatic = new Race(monza)
  assert.equal(automatic.gearbox, "auto")
  assert.equal(automatic.shift(1), false)
  assert.throws(() => new Race(monza, { gearbox: "sequential" }), /gearbox/)
  const manual = new Race(monza, { gearbox: "manual" })
  assert.equal(manual.gearbox, "manual")
  assert.equal(manual.shift(-1), false)
  assert.equal(manual.shift(2), false)
  for (const race of [manual, automatic]) {
    race.input.throttle = 1
    race.input.boost = true
    race.advance(3)
  }
  const p = manual.player
  assert.equal(p.gear, 1)
  assert.ok(p.rpm > 12700 && p.rpm <= 13000)
  assert.ok(p.speed > 27 && p.speed < 28.1)
  assert.ok(manual.cars[1].gear > 1 && automatic.player.gear > 1)
  assert.ok(automatic.player.speed > p.speed + 3)
  assert.ok(manual.shift(1))
  manual.advance(0.35)
  assert.equal(p.gear, 2)
  assert.ok(p.speed > 30)
  assert.equal(manual.shift(-1), false)
})

test("a manual flying start selects a safe gear, blends drive through shifts and resets on recovery", () => {
  const race = new Race(monza, { mode: "time", gearbox: "manual" })
  const p = race.player
  assert.equal(p.gear, 6)
  assert.equal(race.shift(-1), false)
  const rpm = p.rpm,
    speed = p.speed
  race.input.throttle = 1
  assert.ok(race.shift(1))
  assert.equal(p.gear, 7)
  assert.ok(p.rpm < rpm)
  assert.equal(p.speed, speed)
  race.step(6)
  const dip = p.acceleration
  assert.equal(race.shift(1), false)
  race.step(6)
  assert.ok(p.acceleration > dip + 3)
  assert.ok(race.shift(1))
  race.step(12)
  assert.equal(p.gear, 8)
  assert.equal(race.shift(1), false)
  assert.ok(race.shift(-1))
  race.recover()
  assert.equal(p.gear, 1)
  assert.equal(race.shift(1), false)
  race.advance(0.5)
  assert.ok(race.shift(1))
})

test("safe downshifts restore acceleration after braking and a completed race locks the gearbox", () => {
  const hold = new Race(monza, { mode: "time", gearbox: "manual" })
  const change = new Race(monza, { mode: "time", gearbox: "manual", laps: 1 })
  for (const race of [hold, change]) {
    race.input.brake = 1
    while (race.player.speed > 23 && race.time < 5) {
      if (race === change) race.shift(-1)
      race.step()
    }
    race.input.brake = 0
    race.input.throttle = 1
    race.advance(0.25)
  }
  assert.equal(hold.player.gear, 6)
  assert.equal(change.player.gear, 1)
  assert.ok(change.player.speed > hold.player.speed + 1)
  while (!change.finished && change.time < 150) {
    if (change.player.rpm > 12400) change.shift(1)
    if (change.player.rpm < 9700) change.shift(-1)
    change.step()
  }
  assert.ok(change.finished)
  assert.equal(change.shift(-1), false)
  assert.equal(change.shift(1), false)
})

test("manual steering builds lateral load in either direction and unwinds on release", () => {
  for (const sign of [-1, 1]) {
    const race = manualStraight()
    const p = race.player
    race.input.steer = sign
    race.advance(0.3)
    assert.ok(p.steer * sign > 0.8 && p.steer * sign < 1)
    assert.ok(p.yaw * sign > 0.05 && p.lateralG * sign > 2)
    assert.ok(p.offset * sign > 0.8)
    race.input.steer = 0
    race.advance(0.25)
    assert.ok(Math.abs(p.steer) < 0.05)
  }
})

test("a missed braking point sends an unassisted car wide and recovery preserves progress and charge", () => {
  const race = manualStraight()
  const car = race.player
  assert.ok(race.targetSpeed(600) < race.targetSpeed(500))
  near(race.targetSpeed(600), race.targetSpeed(600 - monza.length))
  near(race.targetSpeed(600), race.targetSpeed(600 + 3 * monza.length))
  while (car.impact === 0 && race.time < 10) race.step()
  assert.equal(car.brake, 0)
  assert.ok(car.impact > 0.5)
  assert.ok(car.offTrack && Math.abs(car.offset) < monza.barrier)
  assert.ok(car.speed < 70)
  const { distance, energy } = car
  race.recover()
  assert.equal(car.distance, distance)
  assert.equal(car.energy, energy)
  assert.equal(car.offset, 0)
  assert.equal(car.yaw, 0)
  assert.equal(car.impact, 0)
  assert.equal(car.offTrack, false)
  assert.ok(car.speed <= 12)
  assert.deepEqual(car.sectorTimes, [])
})

test("electric deployment adds power at speed, drains a finite pack and recovers under braking", () => {
  const normal = manualStraight()
  const push = manualStraight()
  push.input.boost = true
  normal.step(24)
  push.step(24)
  const p = push.player
  assert.ok(p.boosting)
  assert.ok(p.speed > normal.player.speed)
  near(p.ersPower, 350)
  near(p.ersPower - normal.player.ersPower, 150)
  near(p.energy, 1 - (350 * push.time) / 4000)
  p.energy = 0.00001
  push.step(2)
  assert.equal(p.energy, 0)
  assert.equal(p.boosting, false)
  assert.equal(p.ersPower, 0)
  push.input.brake = 1
  p.speed = 306 / 3.6
  const start = p.distance
  push.step()
  assert.ok(p.braking && !p.boosting)
  assert.ok(p.ersPower < 0 && p.acceleration < -35)
  while (p.speed > 149 / 3.6 && push.time < 5) push.step()
  assert.ok(p.distance - start > 90 && p.distance - start < 125)
  assert.ok(p.energy > 0.1 && p.energy < 0.2)
  assert.equal(p.gear, 3)
  assert.ok(p.rpm > 9000 && p.rpm <= 13000)
})

test("traffic assistance leaves passing room on straights and yields before the chicane", () => {
  function approach(distance, steer = 0) {
    const race = new Race(monza)
    Object.assign(race.player, { distance, offset: 0, speed: 60 })
    Object.assign(race.cars[1], { distance: distance + 4, offset: 3.2, speed: 56 })
    Object.assign(race.input, { throttle: 1, steer })
    return race.step()
  }
  const straight = approach(100)
  const corner = approach(510)
  assert.equal(straight.player.brake, 0)
  assert.ok(corner.player.braking)
  assert.equal(approach(510, -1).player.brake, 0)
  for (let i = 0; i < 180; i++) {
    straight.step()
    corner.step()
    assert.equal(straight.player.impact, 0)
    assert.equal(corner.player.impact, 0)
  }
  assert.ok(straight.player.distance > straight.cars[1].distance)
  assert.ok(corner.player.distance < corner.cars[1].distance)
})

test("a predicted merge prompts early braking only when assistance is on", () => {
  for (const assist of [true, false]) {
    const race = new Race(monza, { assist })
    Object.assign(race.player, { distance: 100, offset: 0, speed: 60 })
    Object.assign(race.cars[1], { distance: 108, offset: 2.7, speed: 56, yaw: -0.16 })
    race.input.throttle = 1
    race.step()
    assert.equal(race.player.braking, assist)
  }
})

test("a tow reduces drag, and a rear impact separates the cars without pushing the leader across a gate", () => {
  const setup = (offset) => {
    const race = new Race(monza, { assist: false })
    Object.assign(race.player, { speed: 60, distance: 100, offset: 0 })
    Object.assign(race.cars[1], { speed: 60, distance: 117, offset })
    return race
  }
  const tow = setup(0)
  const clean = setup(5)
  tow.advance(0.2)
  clean.advance(0.2)
  assert.ok(tow.player.slipstream > 0.5)
  assert.equal(clean.player.slipstream, 0)
  assert.ok(tow.player.speed > clean.player.speed)
  const race = setup(0)
  const leader = race.cars[1]
  Object.assign(leader, { speed: 10, distance: monza.length / 3 - 0.11 })
  race.player.distance = leader.distance - 5.5
  race.step()
  assert.ok(race.player.impact > 0.5 && leader.impact > 0.5)
  assert.ok(race.player.speed < leader.speed)
  near(leader.distance - race.player.distance, 5.24)
  assert.equal(leader.sector, 1)
  race.step(60)
  assert.equal(race.player.impact, 0)
  assert.equal(leader.sector, 2)
})

for (const track of [monaco, monza]) {
  test(track.name + " time trials use a flying start and add up all sectors and laps", () => {
    const race = new Race(track, { mode: "time", laps: 2 })
    const p = race.player
    assert.equal(race.cars.length, 1)
    assert.equal(p.distance, 0)
    assert.ok(p.speed > 55)
    race.input.throttle = 1
    let fastest = 0,
      slowest = Infinity,
      braking = false
    while (!race.finished && race.time < 240) {
      race.step()
      fastest = Math.max(fastest, p.speed)
      slowest = Math.min(slowest, p.speed)
      braking ||= p.braking
      assert.ok(!p.offTrack && !p.impact)
    }
    assert.ok(race.finished && braking)
    assert.ok(fastest > 70 && slowest < 25)
    assert.equal(p.lap, 2)
    assert.equal(p.distance, track.length * 2)
    assert.equal(p.sectorTimes.length, 6)
    assert.equal(p.lapTimes.length, 2)
    assert.ok(p.sectorTimes.every((v) => v > 0))
    for (let i = 0; i < 2; i++)
      near(
        p.sectorTimes.slice(3 * i, 3 * i + 3).reduce((a, b) => a + b),
        p.lapTimes[i],
      )
    near(p.bestLap, Math.min(...p.lapTimes))
    near(p.lapTimes[0] + p.lapTimes[1], p.finishTime)
    const time = race.time
    race.step(10)
    race.recover()
    assert.equal(race.advance(1), 0)
    assert.equal(race.time, time)
    assert.equal(p.distance, track.length * 2)
  })
}

test("all skill levels race the same course, with quicker rivals on higher settings", () => {
  const results = []
  for (const difficulty of ["rookie", "sport", "pro"]) {
    const race = new Race(monza, { difficulty, laps: 1 })
    race.input.throttle = 1
    race.advance(120)
    assert.ok(race.finished)
    const field = race.standings
    assert.ok(field.every((car) => car.distance > monza.length * 0.85))
    for (let i = 1; i < field.length; i++) {
      const ahead = field[i - 1],
        behind = field[i]
      if (ahead.finishTime === null)
        assert.ok(behind.finishTime === null && ahead.distance >= behind.distance)
      else assert.ok(ahead.finishTime <= (behind.finishTime ?? Infinity))
    }
    results.push(field.indexOf(race.player))
  }
  assert.ok(results[0] < results[2])
})

test("rivals clear stalled traffic and finish in time order on the narrow street circuit", () => {
  const race = new Race(monaco, { laps: 1 })
  race.input.brake = 1
  race.advance(130)
  assert.equal(race.finished, false)
  const order = race.standings
  assert.equal(order[9], race.player)
  assert.ok(order.slice(0, 9).every((car) => car.finishTime > 0 && car.lapTimes.length === 1))
  for (let i = 1; i < 9; i++) assert.ok(order[i - 1].finishTime <= order[i].finishTime)
})
