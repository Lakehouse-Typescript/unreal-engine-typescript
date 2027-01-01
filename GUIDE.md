# World Studio

[Project overview](README.md) · [Quick start](README.md#race-at-monaco-and-monza) · [CLI](README.md#command-line)

[Edit a world](#edit-a-world) · [Play a level](#play-a-level) · [Physics Yard](#physics-yard) · [Embed a game](#embed-a-game) · [Local checks](#local-checks)

[Actors and components](RUNTIME.md) · [File exchange](INTERCHANGE.md)

## Edit a world

The **Pinevale** menu opens a saved level, starts a blank one or generates a new village from an integer seed. A seed fixes the layout of trees, flowers, grass and mountains. Landmarks have stable identities and positions, so the same walking route works across variations.

The outliner groups actors by purpose. Search for an actor with **/**, click it in the outliner or pick it in the viewport. On a small screen the layers and sliders buttons open the outliner and inspector. Use **Add** for buildings, props, trees, gameplay actors, primitives or an imported GLB.

| Action | Control |
| --- | --- |
| Orbit, pan, zoom | Drag, right-drag, scroll. On touch screens use one finger to orbit and two to pan or pinch. |
| Perspective, overhead, front | Camera menu in the viewport |
| Reset view | Home or click the axis widget |
| Select, move, rotate, scale | Q, W, E, R |
| Focus the selected actor | F |
| Meter grid | G |
| Snap | Magnet button. Move in 50 cm increments, rotate by 15° or scale in increments of 0.1. |
| Duplicate or delete | Ctrl D or Delete. Both actions appear in the inspector menu. |
| Undo and redo | Ctrl Z and Ctrl Shift Z |
| Open and save | Ctrl O and Ctrl S |
| Play and stop | P and Esc |

On macOS, Command also works for Ctrl shortcuts. The inspector accepts location in centimeters, yaw in degrees and uniform scale. X points forward, Y right and Z up. The **Variant** field changes colors or geometry for supported props. **Time of day** changes light direction, shadow length and sky color. The global shadow switch, grid and shading mode control the preview.

## Play a level

Add a single **Player Start** and place it in an open area. Its yaw gives the starting camera direction. Use WASD or arrow keys to move, Shift to sprint, Space to jump, E for nearby cottage doors and the mouse wheel to adjust camera distance. Touch screens offer a joystick, jump button, drag-to-look and a door action when in range.

Each play session runs a fresh simulation. Stopping restores the initial positions, doors, crystals and editor view. A saved level also keeps the custom models it uses. **Save** downloads the current JSON. Use the CLI to [embed your level in an offline copy](INTERCHANGE.md#command-line).

### Add a model

Choose **Add → Import GLB**. The importer places a static mesh with a base-centered pivot. It uses the file's scene transforms, base colors and vertex colors. Set **Collision** to give the whole prop a single box. For a multi-part building with passages, use separate objects or add your own [runtime boxes](RUNTIME.md#character-movement-and-collision).

The Blender TypeScript studio example produces `robot-prop.glb`, a frame of the robot and its pedestal ready for placement. [Importing static geometry](RUNTIME.md#import-a-static-glb) also works directly from Node.js.

## Physics Yard

The optional `rapier-typescript` package supplies a native TypeScript solver for movable spheres and crates. Build the two projects in adjacent folders, or install the physics archive in the editor checkout before building.

```sh
npm --prefix ../rapier-typescript ci
npm --prefix ../rapier-typescript run build
npm run viewer
```

Open **Pinevale → Physics Yard** and press **Play**. Walk straight into the center ball to displace the stack. On any level, select a cube or sphere and enable **Simulate physics**. Turn on **Collision** for the stationary objects it should hit. A kinematic player pushes the movable props. The solver handles linear motion, contact impulses, friction and restitution with fixed body orientations. Ball rolling is a visual effect driven by distance traveled.

To use it programmatically, install both local archives. Create a fresh solver per session. A physics-enabled level also works with `play(level, canvas, physics)`. The adapter translates centimeter actor positions to Z-up meters and moves the center of each physics shape above its ground pivot.

```ts
import { PhysicsWorld } from "rapier-typescript"
import { Session, playground } from "unreal-engine-typescript"

const physics = new PhysicsWorld({ gravity: [0, 0, -9.8], timestep: 1 / 60 })
const session = new Session(playground(), physics)
session.world.step(180)
const ball = session.dynamics!.bodies.get("sphere-2")!
ball.applyImpulse([7, 0, 2])
session.world.step(60)
console.log(ball.position)
```

For levels with movable props, the session matches its clock to the solver's `timestep`. At `1 / 120`, `session.world.advance(0.5)` runs 60 physics steps and 60 character ticks. Character-only levels and adapters that omit `timestep` use the standard 60 Hz clock.

The build first resolves an installed physics peer, then a built sibling project. Set `WORLD_STUDIO_PHYSICS=off` for the standalone character build. The resulting offline HTML contains the chosen implementation.

## Embed a game

Use an application bundler and give the canvas a CSS width and height. The player reads keyboard events on the window and pointer events on the canvas. The renderer uses the canvas's displayed dimensions.

```ts
import { play, village } from "unreal-engine-typescript"

const canvas = document.querySelector("canvas")!
const game = play(village(19), canvas)
const tower = game.session.world.get("tower-1")!
tower.onTick((dt) => { tower.yaw += dt * 10 })
window.addEventListener("pagehide", () => game.stop(), { once: true })
```

For direct control, create a `LevelScene` and a `Session` from the same level. Set `session.input`, run `session.world.advance(seconds)`, then call `scene.present(session)` to reflect the simulation in Three.js. `scene.sync(level)` restores the authored placement data. Call `scene.dispose()` when finished. Use `toMeters` and `toCentimeters` when crossing between the coordinate systems.

## Local checks

| Command | Coverage |
| --- | --- |
| `npm test` | Build, strict TypeScript, gameplay, level validation, geometry, GLB, CLI and the offline Python editor test double |
| `npm run test:viewer` | Offline Chromium, desktop and mobile controls, editing, undo, interaction, downloads and reloads |
| `npm run test:package` | Install a packed archive in a temporary project and check TypeScript, CLI, Node and browser consumption |
| `npm run test:physics` | With the physics peer, verify falling, stacking, pushing, doorway collisions and reset |
| `npm run test:blender` | With the sibling Blender example built, place the robot prop in the browser and validate its re-export |

For browser tests, install Playwright's Chromium or set `CHROME_BIN` to a Chrome executable. The browser scripts write previews to `build/`.

After `npm run demo`, use [Blender's native GLB check](reference/blender.py) to compare IDs, geometry and transforms. The [Unreal verification script](INTERCHANGE.md#import-into-unreal-editor) runs in the destination project.
