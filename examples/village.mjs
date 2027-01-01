// Run `npm run demo` from the repository root.

import { zipSync } from "fflate"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { village, LevelScene, Session, saveLevel, unrealBundle } from "unreal-engine-typescript"

const level = village(19)
const output = process.argv[2] ?? "build/demo"
const session = new Session(level)
session.input.forward = 1
session.world.advance(1.2)
console.log(`After a short walk, the player has ${session.collected.size} of ${session.total} crystals.`)

// Export the original level so the next player starts with every crystal available.
const scene = new LevelScene(level)
const files = unrealBundle(scene.exportActors(), level.name)
scene.dispose()
await mkdir(output, { recursive: true })
await writeFile(join(output, "village.json"), saveLevel(level))
await writeFile(join(output, "village.glb"), files["scene.glb"])
await writeFile(join(output, "pinevale-unreal.zip"), zipSync(files, { level: 6 }))
for (const [path, bytes] of Object.entries(files)) {
  const file = join(output, "unreal", path)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, bytes)
}
console.log(`Saved village.json, village.glb, pinevale-unreal.zip and the unreal folder in ${output}`)
