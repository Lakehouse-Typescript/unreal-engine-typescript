import type { Vec3 } from "./runtime.js"

export const catalog = {
  cottage: "Cottage",
  tower: "Clock Tower",
  stall: "Market Stall",
  fountain: "Fountain",
  fence: "Fence",
  lantern: "Street Lamp",
  pine: "Pine",
  tree: "Maple",
  flowers: "Wildflowers",
  rock: "Boulder",
  bush: "Shrub",
  player: "Player Start",
  crystal: "Sun Crystal",
  cube: "Cube",
  sphere: "Sphere",
  cylinder: "Cylinder",
  model: "Static Mesh",
} as const

export type Kind = keyof typeof catalog
export interface Placement {
  id: string
  name: string
  kind: Kind
  location: Vec3
  yaw: number
  scale: number
  variant: number
  shadows: boolean
  solid: boolean
  dynamic?: boolean
  model?: string
}

/** Indexed, Y-up triangles with positions in meters and linear RGB vertex colors. */
export interface Model {
  positions: number[]
  colors: number[]
  indices: number[]
}

export interface Level {
  version: 1
  name: string
  landscape: "meadow" | "plain"
  seed: number
  sun: number
  actors: Placement[]
  models: Record<string, Model>
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}
const validId = (x: unknown) => typeof x === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(x)
const inRange = (n: number, low: number, high: number) => Number.isFinite(n) && n >= low && n <= high
const label = (s: unknown) =>
  typeof s === "string" && s.trim().length > 0 && s.length <= 80 && !/[\u0000-\u001f]/.test(s)

function validateActor(a: Placement) {
  check(
    a && validId(a.id) && label(a.name) && typeof a.kind === "string" && Object.hasOwn(catalog, a.kind),
    "Invalid actor ID, name or kind",
  )
  check(
    Array.isArray(a.location) &&
      a.location.length === 3 &&
      a.location.every((x) => inRange(x, -1e7, 1e7)) &&
      inRange(a.yaw, -36000, 36000) &&
      inRange(a.scale, 0.05, 50) &&
      Number.isInteger(a.variant) &&
      inRange(a.variant, 0, 99),
    "Invalid transform or variant for " + a.id,
  )
  check(typeof a.shadows === "boolean" && typeof a.solid === "boolean", "Invalid actor flags for " + a.id)
  check(a.dynamic === undefined || typeof a.dynamic === "boolean", "Invalid dynamic flag")
  check(
    !a.dynamic || (a.solid && (a.kind === "cube" || a.kind === "sphere")),
    "Use solid cubes or spheres for dynamics",
  )
  check(a.kind !== "player" || a.scale === 1, "Player scale must be 1")
}

export function validateLevel(level: Level): Level {
  check(level && level.version === 1 && label(level.name), "Choose a version 1 level with a name")
  check(
    ["meadow", "plain"].includes(level.landscape) &&
      Number.isSafeInteger(level.seed) &&
      inRange(level.sun, 0, 24),
    "Invalid landscape, seed or time",
  )
  check(
    level.models && typeof level.models === "object" && !Array.isArray(level.models),
    "Invalid model library",
  )
  let triangles = 0
  for (const [id, m] of Object.entries(level.models)) {
    check(
      validId(id) &&
        m &&
        Array.isArray(m.positions) &&
        m.positions.length >= 9 &&
        m.positions.length % 3 === 0 &&
        m.positions.every((n) => inRange(n, -100000, 100000)) &&
        Array.isArray(m.colors) &&
        m.colors.length === m.positions.length &&
        m.colors.every((n) => inRange(n, 0, 1)) &&
        Array.isArray(m.indices) &&
        m.indices.length > 0 &&
        m.indices.length % 3 === 0 &&
        m.indices.every((i) => Number.isInteger(i) && inRange(i, 0, m.positions.length / 3 - 1)),
      "Invalid model " + id,
    )
    triangles += m.indices.length / 3
  }
  check(triangles <= 500000, "Use up to 500,000 imported triangles")
  check(Array.isArray(level.actors) && level.actors.length <= 2000, "Use up to 2,000 actors")
  const ids = new Set(["landscape", "sun"])
  let players = 0
  for (const a of level.actors) {
    validateActor(a)
    check(!ids.has(a.id), "Duplicate or reserved ID " + a.id)
    ids.add(a.id)
    if (a.kind === "player") players++
    if (a.kind === "model")
      check(typeof a.model === "string" && Object.hasOwn(level.models, a.model), "Missing model for " + a.id)
  }
  check(players <= 1, "Use one player start per level")
  return level
}

export function createLevel(name = "Untitled"): Level {
  return validateLevel({ name, version: 1, seed: 42, sun: 14, landscape: "plain", actors: [], models: {} })
}
export function readLevel(input: string): Level {
  return validateLevel(JSON.parse(input))
}
export function saveLevel(level: Level): string {
  return JSON.stringify(validateLevel(level), null, 2) + "\n"
}

/** Adds a serializable actor. Positions are Unreal-style X forward, Y right, Z up in cm. */
export function place(level: Level, kind: Kind, options: Partial<Omit<Placement, "kind">> = {}): Placement {
  const number = level.actors.reduce((n, a) => (a.kind === kind ? n + 1 : n), 1)
  let seq = number
  while (level.actors.some((a) => a.id === kind + "-" + seq)) seq++
  const a: Placement = {
    id: kind + "-" + seq,
    name: catalog[kind] + (number > 1 ? " " + number : ""),
    location: [0, 0, 0],
    yaw: 0,
    scale: 1,
    variant: 0,
    shadows: true,
    solid: !["player", "crystal", "flowers", "bush"].includes(kind),
    ...options,
    kind,
  }
  validateActor(a)
  check(level.actors.length < 2000, "Use up to 2,000 actors")
  check(
    !["landscape", "sun"].includes(a.id) && !level.actors.some((b) => b.id === a.id),
    "Duplicate or reserved ID " + a.id,
  )
  check(
    kind !== "model" || (!!a.model && Object.hasOwn(level.models, a.model)),
    "Choose a model for " + a.name,
  )
  check(
    kind !== "player" || !level.actors.some((b) => b.kind === "player"),
    "This level already has a player start",
  )
  level.actors.push(a)
  return a
}

export function randomSource(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}
