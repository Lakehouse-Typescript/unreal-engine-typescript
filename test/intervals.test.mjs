import assert from "node:assert/strict"
import test from "node:test"
import { Circuit, Race } from "unreal-engine-typescript/racing"
import { CrossingTimes } from "../dist/intervals.js"

const track = new Circuit("monza")
const near = (a, b, tolerance = 1e-9) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < tolerance, a + " vs " + b)

test("stopping and restarting inside a gate preserves the earlier crossing times", () => {
  const clock = new CrossingTimes(0, 500)
  clock.record(0, 2, 0, 0.5)
  near(clock.at(1), 0.25)
  clock.record(2, 2, 0.5, 20)
  clock.record(2, 3, 20, 20.25)
  near(clock.at(1), 0.25)
  near(clock.at(2), 0.5)
  near(clock.at(2.5), 20.125)
  clock.record(3, 6, 24, 24.75)
  near(clock.at(1), 0.25)
  near(clock.at(2.5), 20.125)
  near(clock.at(4), 24.25)
  near(clock.at(5.5), 24.625)
  assert.equal(clock.at(7), null)
})

test("a grid gap needs two line crossings, and the initial partial segment uses sub-tick timing", () => {
  const race = new Race(track)
  const player = race.player,
    rival = race.cars[1]
  assert.equal(race.interval(player), 0)
  assert.equal(race.interval(rival), null)
  assert.equal(race.interval(new Race(track).player), null)
  race.input.throttle = 1
  race.advance(2)
  assert.ok(rival.distance > 0 && player.distance < 0)
  assert.equal(race.interval(rival), null)
  assert.equal(race.interval(player, rival), null)

  const close = new Race(track)
  const front = close.player,
    rear = close.cars[1]
  Object.assign(front, { distance: -0.05, speed: 65 })
  Object.assign(rear, { distance: -0.1, speed: 20 })
  close.step()
  assert.ok(front.distance > rear.distance && rear.distance > 0 && front.distance < 5)
  const passed = ((rear.distance + 0.05) / (front.distance + 0.05)) * close.world.fixedDelta
  near(close.interval(rear), close.time - passed)
  near(close.interval(front, rear), passed - close.time)
})

test("braking intervals follow the leading car's measured trajectory independently of current speeds", () => {
  const race = new Race(track)
  const player = race.player,
    leader = race.cars[1]
  race.input.throttle = 0.78
  const history = [leader.distance]
  let samples = 0,
    largestSpeedError = 0
  while (race.time < 16) {
    race.step()
    history.push(leader.distance)
    if (!leader.braking || player.distance <= 0 || leader.distance <= player.distance) continue
    const i = history.findIndex((d) => d >= player.distance)
    const fraction = (player.distance - history[i - 1]) / (history[i] - history[i - 1])
    const exact = race.time - (i - 1 + fraction) * race.world.fixedDelta
    const estimate = (leader.distance - player.distance) / ((leader.speed + player.speed) * 0.5)
    largestSpeedError = Math.max(largestSpeedError, Math.abs(estimate - exact))
    near(race.interval(player, leader), exact, 0.01)
    near(race.interval(leader), -exact, 0.01)
    samples++
  }
  assert.ok(samples > 20 && largestSpeedError > 0.05)
  const prior = race.interval(leader)
  leader.speed = player.speed = 0
  assert.equal(race.interval(leader), prior)
})

test("a stopped car loses elapsed time across laps and finish cooldown, then finishers retain their exact gaps", () => {
  const race = new Race(track, { laps: 2, assist: false })
  const player = race.player,
    leader = race.cars[1]
  race.input.throttle = 1
  race.advance(6)
  Object.assign(race.input, { throttle: 0, brake: 1 })
  player.offset = 9
  race.advance(4)
  assert.equal(player.speed, 0)
  const initial = race.interval(player, leader)
  assert.ok(initial > 0)
  const stoppedAt = player.distance
  race.advance(100)
  assert.ok(leader.distance > track.length + stoppedAt)
  assert.equal(player.distance, stoppedAt)
  near(race.interval(player, leader), initial + 100)
  race.advance(115)
  assert.equal(race.finished, false)
  near(race.interval(leader), -initial - 215)
  const [first, second] = race.standings
  assert.ok(first.finishTime !== null && second.finishTime !== null)
  const gap = second.finishTime - first.finishTime
  near(race.interval(second, first), gap)
  near(race.interval(first, second), -gap)
  race.advance(1)
  near(race.interval(second, first), gap)
})

test("measured intervals replay identically across render frame sizes and recovery", () => {
  const a = new Race(track),
    b = new Race(track)
  a.input.throttle = b.input.throttle = 1
  a.step(720)
  for (let i = 0; i < 300; i++) b.advance(1 / 50)
  const before = a.cars.map((car) => a.interval(car))
  assert.ok(before.every(Number.isFinite))
  assert.deepEqual(
    before,
    b.cars.map((car) => b.interval(car)),
  )
  a.recover()
  assert.deepEqual(
    before,
    a.cars.map((car) => a.interval(car)),
  )
})
