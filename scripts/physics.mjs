import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Resolve the optional peer for an installed checkout or a local pair of sibling projects.
function resolvePhysics() {
  if (process.env.WORLD_STUDIO_PHYSICS === "off") return
  try {
    return fileURLToPath(import.meta.resolve("rapier-typescript"))
  } catch {}
  const local = fileURLToPath(new URL("../../rapier-typescript/dist/index.js", import.meta.url))
  if (existsSync(local)) return local
}
export const physicsPath = resolvePhysics()
