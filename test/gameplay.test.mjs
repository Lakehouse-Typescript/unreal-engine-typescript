import test from "node:test"
import assert from "node:assert/strict"
import { PerspectiveCamera } from "three"
import {
  createLevel,
  followPlayer,
  LevelScene,
  place,
  Session,
  toCentimeters,
  toMeters,
  village,
} from "unreal-engine-typescript"

// Steer through ordinary input only. A blocked route reaches the step limit.
function walk(game, x, y) {
  const { input, player, world } = game
  for (let i = 0; i < 150; i++) {
    const dx = x - player.location[0],
      dy = y - player.location[1]
    if (Math.hypot(dx, dy) < 5) {
      input.forward = 0
      return
    }
    input.forward = 1
    input.heading = (Math.atan2(dy, dx) * 180) / Math.PI
    world.step()
  }
  assert.fail(`Blocked on the way to ${x},${y} at ${player.location}`)
}

test("a player can collect all five crystals and return to the unchanged editor level", () => {
  const level = village(),
    original = structuredClone(level)
  const game = new Session(level),
    view = new LevelScene(level)
  const { player, world, input } = game
  const avatar = view.objects.get(player.id)
  const start = avatar.position.clone()
  const leg = avatar.getObjectByName("Leg1")
  const rest = leg.rotation.clone()
  assert.equal(game.total, 5)
  assert.equal(game.interact(), false)

  // Visit the fruit market behind the stand, then cross the square westward.
  for (const [x, y] of [
    [-690, 0],
    [-690, 310],
    [-708, 710],
    [-550, 800],
    [-710, 704],
    [-690, 260],
    [-430, 0],
    [-280, -290],
    [-20, -310],
    [140, -480],
  ]) {
    walk(game, x, y)
  }
  assert.equal(game.collected.size, 3)
  const door = game.nearestDoor
  assert.equal(door.actor.name, "Baker's Cottage")
  const hinge = view.objects.get(door.actor.id).getObjectByName("Hinge")
  input.heading = door.actor.yaw + 180
  input.forward = 1
  world.step(60)
  assert.ok(game.nearestDoor && !door.open && !game.moving)
  assert.equal(game.collected.size, 3)
  input.interact = true
  world.step(6)
  assert.ok(door.open && !door.panel.enabled)
  assert.equal(game.interact(), false, "the closing door would intersect the player")
  walk(game, 340, -800)
  assert.equal(game.collected.size, 4)
  view.present(game)
  assert.ok(!leg.rotation.equals(rest))

  // Leave the cottage and collect the last crystal north of the fountain.
  for (const [x, y] of [
    [140, -480],
    [255, -275],
    [400, -170],
    [440, 300],
  ])
    walk(game, x, y)
  assert.equal(game.collected.size, game.total)
  view.present(game)
  assert.ok(hinge.rotation.y > 1.5)
  assert.ok(avatar.position.equals(toMeters(player.location)))
  assert.ok(!avatar.position.equals(start))
  for (const id of game.collected) assert.equal(view.objects.get(id).visible, false)

  view.sync(level)
  assert.equal(hinge.rotation.y, 0)
  assert.ok(avatar.position.equals(start))
  assert.ok(leg.rotation.equals(rest))
  for (const id of game.collected) assert.equal(view.objects.get(id).visible, true)
  assert.deepEqual(level, original)
  view.dispose()
  assert.equal(view.objects.size, 0)
})

test("a low wall blocks walking, a jump clears it, and the camera retracts in front of a high wall", () => {
  const level = createLevel()
  place(level, "player")
  place(level, "cube", { location: [225, 0, 0], scale: 0.5 })
  place(level, "cube", { location: [-230, 0, 0], scale: 2 })
  const game = new Session(level),
    camera = new PerspectiveCamera()
  const { input, world, player } = game
  const distance = followPlayer(camera, game, 0, 0)
  assert.ok(distance > 1 && distance < 1.3)
  assert.equal(camera.position.z, distance)
  input.forward = 1
  world.step(60)
  assert.equal(player.location[0], 200 - player.radius)
  input.jump = true
  world.step(19)
  assert.ok(player.location[2] > 50 && !player.grounded)
  assert.equal(input.jump, false)
  world.step(41)
  assert.ok(player.grounded && player.location[0] > 250)
  assert.equal(player.location[2], 0)
  assert.equal(world.time, 2)
  assert.ok(followPlayer(camera, game, 0, 0) > 4)
})

test("scene sync reflects actor edits, lighting, model replacements and deletions", () => {
  const level = createLevel()
  assert.throws(() => new Session(level), /Player Start/)
  const block = place(level, "cube")
  const view = new LevelScene(level)
  const node = view.objects.get(block.id)
  block.location = [350, -175, 25]
  block.name = "Checkpoint"
  block.scale = 2
  block.yaw = 90
  block.shadows = false
  level.sun = 0
  view.sync(level)
  assert.equal(view.objects.get(block.id), node)
  assert.equal(node.name, block.name)
  assert.deepEqual(node.position.toArray(), [-1.75, 0.25, -3.5])
  assert.deepEqual(toCentimeters(node.position), block.location)
  assert.equal(node.rotation.y, -Math.PI / 2)
  assert.equal(node.scale.x, 2)
  assert.equal(node.children[0].castShadow, false)
  assert.equal(view.sun.intensity, 0)
  const night = view.sky.clone()
  view.setTime(12)
  assert.ok(view.sun.intensity > 0 && !view.sky.equals(night))
  assert.ok(view.scene.fog.color.equals(view.sky))

  level.actors.pop()
  const triangle = (width) => ({
    positions: [0, 0, 0, width, 0, 0, 0, 1, 0],
    colors: Array(9).fill(1),
    indices: [0, 1, 2],
  })
  level.models.flag = triangle(1)
  const flag = place(level, "model", { model: "flag" })
  view.sync(level)
  assert.equal(node.parent, null)
  assert.equal(view.objects.has(block.id), false)
  const width = () => view.objects.get(flag.id).children[0].geometry.attributes.position.getX(1)
  assert.equal(width(), 1)
  level.models.flag = triangle(2)
  view.sync(level)
  assert.equal(width(), 2)
  view.dispose()
})

test("movable props, the player and the physics proxy share the same clock", () => {
  const level = createLevel("Loading bay")
  place(level, "player")
  place(level, "cube", { location: [500, 0, 200], dynamic: true })
  for (const timestep of [1 / 30, 1 / 120, undefined]) {
    const dt = timestep ?? 1 / 60
    const bodies = []
    let steps = 0
    const physics = {
      timestep,
      createBody({ type, position }) {
        const body = { type, position, velocity: [0, 0, 0] }
        bodies.push(body)
        return body
      },
      step() {
        steps++
        for (const body of bodies) body.position[0] += body.velocity[0] * dt
      },
    }
    const session = new Session(level, physics)
    session.input.forward = 1
    session.world.advance(0.123)
    session.world.advance(0.377)
    assert.equal(steps, 0.5 / dt)
    assert.equal(session.world.time, 0.5)
    const proxy = bodies.find((body) => body.type === "kinematic")
    assert.ok(Math.abs(proxy.position[0] - 3.85 * 0.5) < 1e-12)
    assert.ok(Math.abs(session.player.location[0] - 100 * proxy.position[0]) < 1e-12)
    if (timestep) assert.throws(() => session.dynamics.step(timestep * 2), /physics timestep/)
    assert.equal(steps, 0.5 / dt)
  }
  for (const timestep of [0, -1, Infinity, NaN]) {
    assert.throws(() => new Session(level, { timestep }), /fixedDelta/)
  }
  level.actors[1].dynamic = false
  assert.equal(new Session(level, { timestep: 1 / 120 }).world.fixedDelta, 1 / 60)
})
