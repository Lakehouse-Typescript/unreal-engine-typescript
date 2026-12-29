import test from "node:test"
import assert from "node:assert/strict"
import { Actor, Character, Component, DirectionalLight, World } from "unreal-engine-typescript/runtime"

const near = (actual, expected, eps = 1e-7) =>
  assert.ok(Math.abs(actual - expected) <= eps, actual + " vs " + expected)
const vector = (actual, expected) => expected.forEach((x, i) => near(actual[i], x))

test("spawn copies transforms, reserves IDs and destroys by identity", () => {
  const world = new World()
  const origin = [1, 2, 3]
  const first = world.spawn(Actor, { id: "actor-1", location: origin, name: "First" })
  origin[0] = 99
  assert.deepEqual(first.location, [1, 2, 3])
  assert.equal(world.get(first.id), first)
  const light = world.spawn(DirectionalLight, { intensity: 5 })
  assert.equal(light.intensity, 5)
  assert.notEqual(light.id, first.id)
  assert.throws(() => world.spawn(Actor, { id: first.id }), /Duplicate/)
  const other = new World().spawn(Actor, { id: first.id })
  assert.equal(world.destroy(other), false)
  assert.equal(world.destroy(first), true)
  assert.equal(first.destroyed, true)
  assert.equal(world.get(first.id), undefined)
  const replacement = world.spawn(Actor, { id: first.id })
  assert.equal(first.destroy(), false)
  assert.deepEqual(world.actors, [light, replacement])
})

test("actors tick before behaviors, disabled components wait and listeners unsubscribe", () => {
  const calls = []
  class Marker extends Component {
    beginPlay() {
      calls.push("attach " + this.owner.id)
    }
    tick(dt) {
      calls.push("component " + dt)
    }
    endPlay() {
      calls.push("detach")
    }
  }
  class Switch extends Actor {
    beginPlay() {
      calls.push("begin")
    }
    tick() {
      calls.push("actor")
    }
    endPlay() {
      calls.push("end")
    }
  }
  const w = new World({ fixedDelta: 0.25 })
  const a = w.spawn(Switch, { id: "door" })
  const marker = a.addComponent(new Marker())
  assert.throws(() => a.addComponent(marker), /owner/)
  marker.enabled = false
  const stop = a.onTick((dt) => calls.push("listener " + dt))
  w.step()
  stop()
  marker.enabled = true
  w.step(2)
  a.destroy()
  w.step()
  assert.deepEqual(calls, [
    "begin",
    "actor",
    "listener 0.25",
    "actor",
    "attach door",
    "component 0.25",
    "actor",
    "component 0.25",
    "detach",
    "end",
  ])
  assert.throws(() => a.addComponent(new Marker()), /destroyed/)
})

test("tick snapshots defer new actors, immediately skip destroyed actors and reject nested stepping", () => {
  const w = new World()
  const events = []
  const spawner = w.spawn(Actor)
  const target = w.spawn(Actor)
  target.onTick(() => events.push("old"))
  spawner.onTick(() => {
    assert.throws(() => w.step(), /in progress/)
    events.push("spawn")
    w.spawn(Actor).onTick(() => events.push("new"))
    target.destroy()
    spawner.destroy()
  })
  spawner.onTick(() => events.push("late"))
  w.step(2)
  assert.deepEqual(events, ["spawn", "new"])
  assert.equal(w.frame, 2)
})

test("elapsed wall time preserves remainder and replays the same movement and jump", () => {
  function setup() {
    const w = new World()
    const p = w.spawn(Character)
    p.onTick((dt) => {
      if (w.frame === 37) p.jump()
      p.yaw += 90 * dt
      p.moveForward(300 * dt)
    })
    return [w, p]
  }
  const [w1, p1] = setup()
  const [w2, p2] = setup()
  w1.step(60)
  for (let i = 0; i < 100; i++) w2.advance(0.01)
  assert.equal(w2.frame, 60)
  assert.equal(w2.time, 1)
  assert.deepEqual(p1.location, p2.location)
  assert.equal(p1.velocityZ, p2.velocityZ)
  assert.equal(w2.advance(1 / 120), 0)
  assert.equal(w2.advance(1 / 120), 1)
})

test("yaw in degrees maps forward and strafe distances to world coordinates", () => {
  const p = new World().spawn(Character, { yaw: 90 })
  p.moveForward(100)
  p.moveRight(25)
  vector(p.location, [-25, 100, 0])
  p.yaw = -45
  p.moveForward(100 * Math.SQRT2)
  vector(p.location, [75, 0, 0])
})

test("swept wall collision blocks tunneling, preserves slide and handles a second wall", () => {
  const w = new World()
  const p = w.spawn(Character)
  const wall = w.spawn(Actor, { location: [200, 0, 100] })
  const box = wall.addBox({ halfSize: [1, 500, 100] })
  p.move(50000, 70)
  vector(p.location, [167, 70, 0])
  p.move(100, 20)
  vector(p.location, [167, 90, 0])
  wall.addBox({ offset: [-200, 200, 0], halfSize: [500, 2, 100] })
  p.location = [0, 0, 0]
  p.move(800, 550)
  vector(p.location, [167, 166, 0])
  box.enabled = false
  p.move(60, 0)
  vector(p.location, [227, 166, 0])
})

test("actor transforms rotate and scale offset colliders, including oblique sliding", () => {
  const w = new World()
  const p = w.spawn(Character, { radius: 20 })
  const wall = w.spawn(Actor, { yaw: 45, scale: 2 })
  wall.addBox({ offset: [100, 0, 50], halfSize: [10, 300, 50] })
  p.move(400, 0)
  // In wall coordinates the point stops 160 cm forward and keeps its transverse motion.
  const c = Math.SQRT1_2
  vector(p.location, [160 * c + 200, 160 * c - 200, 0])
  wall.scale = 1
  wall.yaw = 90
  p.location = [0, 0, 0]
  p.move(0, 300)
  vector(p.location, [0, 70, 0])
})

test("rounded corners allow diagonal clearances and exact grazing", () => {
  const w = new World()
  const p = w.spawn(Character, { radius: 10 })
  w.spawn(Actor, { location: [100, 100, 50] }).addBox({ halfSize: [20, 20, 50] })
  p.move(72, 72)
  vector(p.location, [72, 72, 0])
  p.move(100, 100)
  vector(p.location, [80 - 10 * Math.SQRT1_2, 80 - 10 * Math.SQRT1_2, 0])
  p.location = [0, 70, 0]
  p.move(200, 0)
  vector(p.location, [200, 70, 0])
  p.location = [73, 80, 0]
  p.move(20, 0)
  near(p.location[0], 73)
  p.move(-10, 0)
  near(p.location[0], 63)
})

test("vertical sweep lands on a thin platform, walks off, jumps and hits a ceiling", () => {
  const w = new World({ fixedDelta: 0.1, gravity: -1000 })
  const p = w.spawn(Character, { location: [0, 0, 500], height: 100, jumpSpeed: 400 })
  p.velocityZ = -8000
  w.spawn(Actor, { location: [0, 0, 99] }).addBox({ halfSize: [60, 60, 1] })
  w.step()
  assert.equal(p.grounded, true)
  assert.equal(p.velocityZ, 0)
  near(p.location[2], 100)
  p.move(200, 0)
  w.step()
  assert.equal(p.grounded, false)
  near(p.location[2], 90)
  w.step(5)
  near(p.location[2], 0)
  w.spawn(Actor, { location: [200, 0, 125] }).addBox({ halfSize: [100, 100, 5] })
  assert.equal(p.jump(), true)
  assert.equal(p.jump(), false)
  w.step()
  near(p.location[2], 20)
  assert.equal(p.velocityZ, 0)
  assert.equal(p.grounded, false)
  w.step(2)
  assert.equal(p.grounded, true)
})

test("vertical motion clears low boxes and passes over the edge of a world without a floor", () => {
  const w = new World({ fixedDelta: 0.1, groundZ: null, gravity: -100 })
  const p = w.spawn(Character, { location: [0, 0, 200] })
  w.spawn(Actor, { location: [80, 0, 15] }).addBox({ halfSize: [20, 20, 15] })
  p.move(250, 0)
  w.step(25)
  vector(p.location, [250, 0, -125])
  assert.equal(p.grounded, false)
  assert.equal(p.jump(), false)
})

test("traces report closest box, impact normal and offset, honoring ignore and flags", () => {
  const w = new World()
  const far = w.spawn(Actor, { location: [100, 100, 100] })
  far.addBox({ halfSize: [10, 10, 10] })
  const close = w.spawn(Actor, { location: [100, 0, 100], yaw: 90, scale: 2 })
  const box = close.addBox({ offset: [25, 0, 0], halfSize: [4, 8, 10] })
  const start = [100, 0, 100],
    end = [100, 200, 100]
  const hit = w.lineTrace(start, end)
  assert.equal(hit.actor, close)
  assert.equal(hit.box, box)
  vector(hit.location, [100, 42, 100])
  vector(hit.normal, [0, -1, 0])
  near(hit.distance, 42)
  assert.equal(w.lineTrace(start, end, close).actor, far)
  box.trigger = true
  assert.equal(w.lineTrace(start, end).actor, far)
  box.trigger = false
  box.enabled = false
  assert.equal(w.lineTrace(start, end).actor, far)
  assert.equal(w.lineTrace(start, [100, 89, 100]), null)
  assert.equal(w.lineTrace(start, start), null)
  assert.equal(w.lineTrace([0, 0, 3], [0, 0, -5]), null)
  const above = w.lineTrace([100, 100, 200], [100, 100, 20])
  vector(above.normal, [0, 0, 1])
  near(above.distance, 90)
  const inside = w.lineTrace([100, 100, 100], end)
  near(inside.distance, 0)
  vector(inside.normal, [0, 0, 0])
})

test("triggers send one event per boundary crossing and allow interaction to remove actors", () => {
  const w = new World()
  const p = w.spawn(Character)
  const trigger = w.spawn(Actor, { location: [100, 0, 50] }).addBox({ halfSize: [15, 15, 10], trigger: true })
  const events = []
  const stop = trigger.onEnter((c) => {
    assert.equal(c, p)
    events.push("enter")
  })
  trigger.onExit((c) => {
    assert.equal(c, p)
    events.push("exit")
  })
  p.move(100, 0)
  w.step(3)
  p.move(100, 0)
  w.step(2)
  p.move(-100, 0)
  w.step(2)
  trigger.enabled = false
  w.step()
  assert.deepEqual(events, ["enter", "exit", "enter", "exit"])
  stop()
  trigger.enabled = true
  trigger.onEnter(() => trigger.owner.destroy())
  w.step(3)
  assert.equal(w.actors.length, 1)
  assert.equal(events.length, 4)
})

test("invalid frame counts, transforms and collider sizes fail before stepping", () => {
  assert.throws(() => new World({ fixedDelta: 0 }), /positive/)
  assert.throws(() => new World({ gravity: NaN }), /finite/)
  const w = new World()
  for (const n of [-1, 0.5, Infinity, NaN]) assert.throws(() => w.step(n), /integer/)
  for (const n of [-0.1, Infinity, NaN]) assert.throws(() => w.advance(n), /seconds/)
  assert.throws(() => w.spawn(Actor, { id: " " }), /id/)
  assert.throws(() => w.spawn(Actor, { scale: -1 }), /scale/)
  assert.throws(() => w.spawn(Actor, { location: [1, NaN, 0] }), /location/)
  assert.throws(() => w.spawn(Character, { height: 0 }), /height/)
  assert.throws(() => w.spawn(DirectionalLight, { intensity: -1 }), /intensity/)
  assert.equal(w.actors.length, 0)
  const p = w.spawn(Character)
  assert.throws(() => p.addBox({ halfSize: [20, 0, 30] }), /halfSize/)
  assert.throws(() => p.move(NaN, 10), /dx/)
  assert.throws(() => (p.location = [1, 2]), /location/)
  assert.throws(() => w.lineTrace([0, 0, 0], [0, 0, Infinity]), /end/)
  assert.equal(w.frame, 0)
})
