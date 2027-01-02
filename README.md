# Unreal Engine TypeScript - Build 3D levels and export them to Unreal Editor

Build a 3D level in TypeScript, edit it in your browser and walk through it in third person. The editor works offline. You can also simulate the same level in Node.js or export its geometry and lighting as editable Unreal Editor actors.

Node.js 20+ · [Quick start](#race-at-monaco-and-monza) · [Install from source](#install-from-source) · [CLI](#command-line) · [Apex GP](RACING.md) · [World Studio](https://github.com/Lakehouse-Typescript/unreal-engine-typescript/blob/main/GUIDE.md) · [Runtime](RUNTIME.md) · [Unreal Editor and GLB](INTERCHANGE.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE)

![Pinevale with a market square, timber cottages and a clock tower in the offline level editor](examples/pinevale.png)

## Race at Monaco and Monza

From the repository root, build the racing demo with Node.js 20 or newer.

```sh
npm ci
npm run race
```

Open `build/racing.html` in a browser with WebGL 2. Pick **Grand Prix** for a ten-car race or **Time trial** for a solo lap. Choose a circuit and livery, then select **Start race**.

| Action | Keys |
| --- | --- |
| Accelerate and brake | **W** and **S** |
| Steer | **A** and **D** |
| Deploy extra power (ERS) | **Space** |
| Check tyre temperature, wear and grip | **T** |
| Open the radio or select your Radio Mirror Park playlist | **N** or **2** |

The [racing guide](RACING.md) covers tyre strategy, lighting, cockpit controls and animated GLB replays. The [runtime guide](RUNTIME.md#vehicle-dynamics-and-suspension) shows how to reuse the tyre and suspension models in another simulation.

![Racing at Monaco with the field ahead](examples/apex-gp.jpg)

## Play Pinevale

Use Node.js 20 or newer and a browser with WebGL 2.

```sh
npm ci
npm run viewer
```

Open `build/viewer.html` directly in your browser. The editor, village, font, icons and renderer are all in that file.

1. Click **Play**. Walk toward the fountain with **WASD**. Drag to look around, hold **Shift** to sprint and press **Space** to jump.
2. Find the five sun crystals. Press **E** at the door of Baker's Cottage to reach the one inside.
3. Press **Esc**. Select a building, use **W** to move it, **E** to rotate it or **R** to resize it. Press **F** to frame your selection.
4. Choose **Save** for an editable JSON file. **Export** offers a GLB snapshot and a ZIP for Unreal Editor.

The [optional physics setup](GUIDE.md#physics-yard) adds a second level with a stack of crates and three bouncing balls.

## Simulate a level

You can also run the level from the terminal. After building either demo, save this as `level.mjs` in the repository root and run `node level.mjs`. After 60 steps, the player has collected one crystal and the program prints `1`.

```ts
import { createLevel, place, Session } from "unreal-engine-typescript"

const level = createLevel("First steps")
place(level, "player")
place(level, "crystal", { location: [350, 0, 0] })

const game = new Session(level)
game.input.forward = 1
game.world.step(60)
console.log(game.collected.size) // 1
```

In a browser application, import `play` and call `play(level, canvas)`. The returned game exposes the session, camera and scene. Call `game.stop()` to release it. For custom game logic, import `World`, `Actor`, `Character` and `Component` from `unreal-engine-typescript/runtime`.

## Export a village

```sh
npm run demo
node dist/cli.js check build/demo/village.json
```

The [demo](examples/village.mjs) writes the JSON level, a GLB and a complete `build/demo/unreal` folder. Run the included import and verification scripts in an Unreal project with Python and Interchange enabled. The [exchange guide](INTERCHANGE.md) explains actor IDs, local overrides and repeated imports.

To use the library in another project, run `npm pack` here and install the resulting archive there with `npm install`. The [development guide](GUIDE.md#local-checks) covers browser interaction, package installation and external reference checks.

This independent TypeScript project uses Three.js for rendering. Epic Games distributes Unreal Engine separately. Unreal Engine is a trademark of Epic Games, Inc.

## Command line

After `npm run build`, use `node dist/cli.js --help` for options or `node dist/cli.js --version` to check the version. The installed command is `unreal-ts`.

Run `check` on the JSON file the village demo creates. Compare the summary after editing the level in World Studio. Keep the same seed when you want to reproduce the original layout.

## Install from source

### Run the local CLI

After `npm install` and `npm run build` in the repository root, use these commands to see the options and version for `unreal-ts`.

```sh
npm run --silent cli -- --help
npm run --silent cli -- --version
```

### Test the npm archive

Pack the checkout and install the archive in a temporary project. The final command prints the version of `unreal-ts` from that project.

```sh
npm install
app=$(mktemp -d)
npm pack --silent --pack-destination "$app"
npm --prefix "$app" install "$app"/*.tgz
"$app/node_modules/.bin/unreal-ts" --version
```
