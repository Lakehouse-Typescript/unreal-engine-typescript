# Levels, GLB and Unreal Editor

Keep the level JSON as your editable source. It carries placements, the terrain seed, custom model data, player start and time of day. Use the GLB for a portable 3D snapshot. Choose the Unreal bundle for individually editable actors and repeat imports.

## Command line

In a checkout, run `npm run build` and use `node dist/cli.js` in place of `unreal-ts`. Installing the package supplies the `unreal-ts` command.

```sh
unreal-ts demo build/demo --seed 19
unreal-ts check build/demo/village.json
unreal-ts editor build/preview.html build/demo/village.json
unreal-ts export build/demo/village.json build/exchange
```

| Command | Result |
| --- | --- |
| `demo [directory] [--seed 19]` | Writes `village.json`, `village.glb` and `unreal/` under the chosen folder. The default is `build/demo`. |
| `check level.json` | Validates the level and prints a JSON summary including counts and the player start ID. A validation error exits with status 1. |
| `editor [file.html] [level.json]` | Builds a standalone WebGL 2 editor with the supplied level embedded. The defaults are `build/viewer.html` and the sample village. |
| `export level.json directory` | Writes `scene.glb` and a self-contained `unreal/` folder, including its own copy of the snapshot. |

Open the HTML file directly in a browser. Save the level as JSON after editing. To share the edited world as a playable HTML file, run the editor command with the newly saved JSON.

## Import into Unreal Editor

1. Extract the editor's Unreal ZIP or open the CLI's `unreal/` folder. Keep the scripts, `manifest.json` and `meshes/` together.
2. Enable [Python Editor Script Plugin](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python) and [Interchange](https://dev.epicgames.com/documentation/en-us/unreal-engine/importing-assets-using-interchange-in-unreal-engine) in the destination project. Use the default glTF static mesh pipeline with vertex colors set to **Replace**.
3. Open the destination level in edit mode. For a partitioned world, load the entire import area. Run **Tools > Execute Python Script** and select `import_level.py` from a trusted bundle.
4. On a fresh import, run `verify_level.py` from the same menu. It compares actor identity, labels, transforms, light intensity and local mesh bounds with the exported snapshot. Read its report in the Output Log.
5. Review the actors and save the level. The script groups actor edits in an undoable transaction. Imported assets are saved separately under `/Game/UnrealTS`.

### Repeat an import

Use the same level name and actor IDs. Rename a cottage, change a tree's scale in TypeScript and rerun the import. The script matches each loaded actor in the current level by its `uets_` tag. The tag tracks each field's last imported value. A manually moved tree keeps its position while its generated scale updates.

Local edits take precedence independently for label, position, rotation, scale, mesh, light intensity and light color. The verifier reports those differences when run on an edited level. Each tagged actor should have a single owner. When duplicating an actor in Unreal, remove the generated tag from the copy. Actors omitted from a later export stay in the level for review. An actor removed only in Unreal returns on the next import if the source still includes its ID. A new level name starts a separate set of actors.

Equal model files share one static mesh asset. Changes to geometry or material factors produce a new asset, so older levels can keep their original versions.

## Use the TypeScript API

```js
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { createLevel, place, saveLevel, LevelScene, unrealBundle } from "unreal-engine-typescript"

const level = createLevel("Lookout")
place(level, "tower", { id: "clock", location: [800, 120, 0], yaw: 30 })
place(level, "player", { location: [0, 0, 0] })
await writeFile("lookout.json", saveLevel(level))

const scene = new LevelScene(level)
const bundle = unrealBundle(scene.exportActors(), level.name)
scene.dispose()
for (const [path, bytes] of Object.entries(bundle)) {
  const target = join("exchange", path)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, bytes)
}
```

For a single file, use `writeGLB(scene.exportActors())`. Place repeated props together in the iterable to share their mesh in the GLB. Each actor retains its own ID, transform and pivot. Both exporters accept an iterable of `{ id, name, object }` entries. Supply a Three.js mesh, group or targeted directional light as each root. Keep its world transform representable by translation, rotation and nonzero scale. The exporter flattens visible mesh descendants at the current pose and preserves the root pivot. Set `object.userData.excludeFromExport = true` on helpers to leave them in the editor.

For an existing binary model, use `level.models.arch = importModel(bytes)`, then `place(level, "model", { model: "arch" })`. The importer flattens the active glTF 2.0 scene into static triangles, centers the base pivot and multiplies vertex RGB by material base color. Use a self-contained GLB up to 64 MiB with dense geometry attributes. The level can hold 500,000 imported triangles across its model library.

## Coordinate and rendering conventions

- The runtime and actor manifest use [Unreal coordinates](https://dev.epicgames.com/documentation/en-us/unreal-engine/coordinate-system-and-spaces-in-unreal-engine) in centimeters, with X forward, Y right and Z up. Yaw runs from +X toward +Y in degrees.
- The Three.js scene and `scene.glb` use Y-up meters. A position `[x, y, z]` in the runtime becomes `[y, z, -x] / 100` in Three.js. Mesh files in `meshes/` use the local orientation expected by Interchange.
- The GLB snapshot carries triangles, normals, vertex colors, material base color, roughness, metalness, opacity, emission and directional lighting. For textured assets, bake the desired colors into vertices for this workflow. Keep animation, collision, triggers and gameplay in the TypeScript level. The Unreal import creates static mesh actors and directional lights.

## Verification

`npm test` checks exported geometry with the Khronos glTF Validator, reads snapshots back through Three.js and exercises CLI output. With Python 3 installed it also tests repeated sync, hand edits, duplicate IDs and the verifier against an in-memory editor double. Run the two bundle scripts in your target Unreal Editor to verify the installed Interchange configuration and native import.

For a second import check in a checkout with Blender 4.5 on the path, run these commands.

```sh
npm run demo
blender --background --factory-startup --disable-autoexec --python-exit-code 1 \
  --python reference/blender.py -- build/demo/unreal
```

Blender reads the full scene GLB. The checker matches actor IDs, transforms and the sun direction against the manifest, then checks triangle counts and local bounds against each individual mesh file.
