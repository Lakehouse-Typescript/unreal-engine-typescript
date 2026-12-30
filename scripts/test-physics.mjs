import assert from "node:assert/strict"
import { pathToFileURL } from "node:url"
import { physicsPath } from "./physics.mjs"
import { playground, createLevel, place, Session, LevelScene } from "unreal-engine-typescript"

if (!physicsPath) throw new Error("Install the rapier-typescript peer or build the sibling project first.")
const { PhysicsWorld } = await import(pathToFileURL(physicsPath).href)
const solve = () => new PhysicsWorld({ gravity: [0, 0, -9.8], timestep: 1 / 60 })
const drop = createLevel("Drop")
place(drop, "player", { location: [-1000, 0, 0] })
place(drop, "cube", { id: "crate", location: [0, 0, 1000], dynamic: true })
for (const hz of [30, 60, 120]) {
  const physics = new PhysicsWorld({ timestep: 1 / hz })
  const trial = new Session(drop, physics)
  assert.equal(trial.world.advance(0.5), hz / 2)
  assert.equal(trial.world.time, physics.time)
  const bottom = trial.world.get("crate").location[2] / 100
  assert.ok(Math.abs(bottom - (10 - 0.5 * 9.81 * 0.5 ** 2)) < 1e-12)
}
const level = playground()
const initial = JSON.stringify(level)
const session = new Session(level, solve())
const scene = new LevelScene(level)
const bodies = session.dynamics.bodies
assert.equal(bodies.size, 15)
const ball = bodies.get("sphere-2")
const top = bodies.get("cube-11")
session.world.step(180)
assert.ok(Math.abs(ball.position[2] - 0.44) < 0.04, "ball reaches the ground")
assert.ok(Math.abs(top.position[2] - 2.425) < 0.045, "stack stays upright")
const before = ball.position[0]
session.input.forward = 1
session.world.step(77)
assert.ok(ball.position[0] > before + 1, "walking pushes the ball")
session.world.step(90)
assert.ok(Math.abs(top.position[0] - 1.45) > 0.3 || top.position[2] < 2, "the player can displace the stack")
scene.present(session)
assert.ok(Math.abs(scene.objects.get("sphere-2").position.z + ball.position[0]) < 1e-6)
scene.sync(level)
assert.equal(scene.objects.get("sphere-2").position.y, 1.9)
assert.equal(JSON.stringify(level), initial)
scene.dispose()

const test = createLevel("Push")
place(test, "player", { location: [0, -500, 0] })
place(test, "cube", { location: [0, 0, 0], dynamic: true })
place(test, "cottage", { location: [650, 0, 0], yaw: 180 })
const game = new Session(test, solve())
const body = game.dynamics.bodies.get("cube-1")
body.applyImpulse([44, 0, 0])
game.world.step(50)
assert.ok(body.position[0] > 1 && body.position[0] < 3.7)
game.player.location = [275, 0, 0]
assert.ok(game.interact(), "open the door")
game.player.location = [0, -500, 0]
body.applyImpulse([32, 0, 0])
game.world.step(35)
assert.ok(body.position[0] > 4.6, "the dynamic cube passes through the doorway")
console.log(
  "Verified stacked crates, player pushes, mass and impulses, door collisions, scene sync and reset.",
)
