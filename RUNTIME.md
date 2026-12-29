# Gameplay and static models

## Run a simulation

The `unreal-engine-typescript/runtime` entry point works in Node.js and browsers. It uses plain TypeScript and runs independently of the renderer. Positions use centimeters. X points forward, Y points right and Z points up. Positive yaw rotates from +X toward +Y in degrees.

```ts
import { Actor, Character, World } from "unreal-engine-typescript/runtime"

const world = new World()
const player = world.spawn(Character, { id: "runner" })
const gate = world.spawn(Actor, { id: "gate", location: [300, 0, 100] })
const panel = gate.addBox({ halfSize: [10, 120, 100] })

const stop = player.onTick((dt) => player.moveForward(300 * dt))
world.step(60)
console.log(player.location) // [258, 0, 0]

panel.enabled = false
world.step(30)
stop()
console.log(player.location) // [408, 0, 0]
```

The near face of the gate is 290 cm from the start. The player's radius is 32 cm, so its center stops at 258 cm.

### Time and lifecycle

Use `world.step(count)` for replay and tests. Each step advances `world.frame` by one and `world.time` by `world.fixedDelta` seconds, which defaults to 1/60. In a render loop, pass elapsed seconds to `world.advance(seconds)`. It runs whole steps, returns their count and carries the remaining time into the next call.

- `world.spawn(Type, options)` constructs an actor and registers it by ID. Supply a stable ID for `world.get(id)` or let the world assign one. The optional `mesh` string is a label for rendering code.
- Actors tick in spawn order. Each actor runs `beginPlay()` before its first tick, then `tick(dt)`, registered `onTick` listeners and enabled components. Newly spawned actors start ticking on the next step.
- After actor updates, the world integrates character gravity and checks trigger overlaps.
- `actor.destroy()` or `world.destroy(actor)` removes the actor immediately. Each component and actor that started receives `endPlay()` once.

A component belongs to one actor. Set `enabled` to pause and resume its updates.

```ts
import { Actor, Component, World } from "unreal-engine-typescript/runtime"

class Spin extends Component {
  override tick(dt: number) {
    this.owner.yaw += 90 * dt
  }
}

const world = new World()
const fan = world.spawn(Actor)
const spin = fan.addComponent(new Spin())
world.step(60)
spin.enabled = false
console.log(fan.yaw) // 90
```

### Character movement and collision

A character's location is at its feet. Its default cylinder measures 32 cm in radius and 165 cm tall. Supply `radius` and `height` at spawn or adjust the actor's uniform `scale`.

- `moveForward(cm)` and `moveRight(cm)` use yaw. `move(dx, dy)` uses the world axes. Movement takes effect immediately, sweeps against oriented boxes and slides along walls.
- `jump()` gives a grounded character an upward speed of 420 cm/s and returns true. While airborne it returns false. Read `grounded` and `velocityZ` after stepping to inspect the result.
- Gravity defaults to −980 cm/s². Set `new World({ groundZ: null })` for worlds built from explicit platforms, or give `groundZ` a floor height.
- `actor.addBox({ halfSize, offset })` defines a box in actor-local centimeters. Its center and extents follow the actor's location, yaw and scale. An enabled solid box blocks characters and participates in line traces. Add boxes to describe the collision shapes of rendered meshes.
- `world.lineTrace(start, end, ignore?)` returns the closest solid box hit on a segment or `null` for a clear segment. The hit contains `actor`, `box`, `distance`, `location` and `normal`. A trace starting inside a box returns zero distance and a zero normal. The implicit floor applies to character motion only.

Set `trigger: true` for a walk-through volume. The world samples overlaps at the end of each step. Choose a volume wide enough for a character to enter during a step at its fastest speed.

```ts
const pickup = world.spawn(Actor, { location: [500, 0, 80] })
const zone = pickup.addBox({ halfSize: [35, 35, 35], trigger: true })
zone.onEnter((character) => {
  console.log(character.id, "collected", pickup.id)
  pickup.destroy()
})
```

Both `onEnter` and `onExit` return unsubscribe functions. Use `DirectionalLight` for a light actor with `color` and `intensity` properties. The host renderer decides how to display it.

## Vehicle dynamics and suspension

The renderer-independent runtime also includes a four-tyre model, suspension and two utilities for motion. This example samples braking and turning on an uphill, banked section of Monaco.

```ts
import { VehicleDynamics, Suspension } from "unreal-engine-typescript/runtime"
import { Circuit } from "unreal-engine-typescript/racing"

const vehicle = new VehicleDynamics({ compound: "soft" })
const suspension = new Suspension()
const track = new Circuit("monaco")
const dt = 1 / 120
const distance = 380
const { grade, bank } = track.sample(distance)
const forces = vehicle.step(dt, {
  speed: 56,
  longitudinal: -19,
  lateral: 8,
  grade,
  bank,
})
suspension.step(dt, vehicle.tyres, track, distance, 0, 0)
console.log(forces.gripUsed, vehicle.tyres[0].load, suspension.pitch)
```

Vehicle inputs use meters, seconds and radians. Positive longitudinal acceleration points forward and positive lateral acceleration points right. Grade is rise per meter. A positive bank raises the right edge. The returned accelerations include tyre forces and gravity, with aerodynamic drag and rolling resistance left to the caller. Integrate them once per physics tick. The four contacts are ordered front left, front right, rear left, rear right. Each reports load in newtons, temperature in °C, wear from 0 to 1 and a grip multiplier.

`Suspension` accepts any `SuspensionRoad` with a surface sampler, kerb function and kerb height. Read `contact` for wheel heights relative to the tangent plane. Apply `heave`, `pitch` and `roll` to the chassis relative to the road. Positive pitch lifts the nose and positive roll lifts the right side.

- `new DampedSpring(5, 0.8)` uses a frequency in Hz and a damping ratio. Call `step(dt, target)` to return the new value, or `reset(value)` to start at rest. Its solution is exact for a constant target over the step.
- `new PeriodicSpline(100, [[0, 0], [25, 3], [80, -1]])` builds a closed profile with smooth slopes. Call `sample(distance)` for the interpolated value and its derivative, including over negative distances and repeated laps.

## Sky and lighting

`LevelScene` and Apex GP share the camera-relative `DaylightSky` from the main package. Call `levelScene.setTime(hour)` to set the sun and sky together. For a custom Three.js scene, add `sky.mesh`, then use `sky.setLight(direction, horizonColor, daylight)` and `sky.setTime(elapsedSeconds)` to animate the clouds. Call `sky.dispose()` to remove the mesh and release its geometry, material and texture.

## Import a static GLB

Use the main entry point for scene and model operations. This Node.js example embeds a model in a level and places two instances of the same geometry.

```js
import { readFile, writeFile } from "node:fs/promises"
import { createLevel, importModel, place, saveLevel } from "unreal-engine-typescript"

const level = createLevel("Robot courtyard")
level.models.robot = importModel(await readFile("robot-prop.glb"))
place(level, "model", { model: "robot", location: [400, 300, 0], scale: 0.5, solid: false })
place(level, "model", { model: "robot", location: [400, -300, 0], scale: 0.5, yaw: 45, solid: false })
place(level, "player")
await writeFile("courtyard.json", saveLevel(level))
```

Keep each GLB focused on one prop. The Blender TypeScript studio demo creates `build/studio/robot-prop.glb` with the robot on its pedestal at frame 9. Use `solid: true` for collision with the model’s bounding box.

In a browser, pass `new Uint8Array(await file.arrayBuffer())` to `importModel`. The importer reads the selected bytes locally. The [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) defines its source layout.

| Input      | Behavior                                                                                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container  | Self-contained GLB 2.0 up to 64 MiB, one JSON chunk and one embedded binary buffer                                                                                                  |
| Scene      | Active scene or scene 0, with a node tree up to 256 levels deep. The importer bakes matrix or translation, rotation and scale transforms into a static mesh at the authored pose.   |
| Geometry   | Core triangle primitives with dense float positions, interleaved or tightly packed, and optional unsigned 8-, 16- or 32-bit indices. Mirrored transforms preserve face orientation. |
| Appearance | Opaque linear RGB from the material base color factor multiplied by optional float or normalized unsigned 8- or 16-bit `COLOR_0`. The renderer computes normals from geometry.      |
| Placement  | Y-up mesh coordinates in meters, centered horizontally with the lowest point at Y = 0. Level placements use Z-up centimeters.                                                       |
| Limits     | Up to 500,000 triangles across the level's imported model library and coordinates within 100,000 m of each model pivot.                                                             |

For textured assets, bake colors to vertices before export. For rigs, morphs and animated poses, export a static frame with transforms applied. Choose dense, uncompressed attributes for interchange.
