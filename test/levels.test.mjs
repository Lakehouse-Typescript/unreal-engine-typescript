import { test } from "node:test"
import assert from "node:assert/strict"
import {
  createLevel,
  place,
  saveLevel,
  readLevel,
  validateLevel,
  village,
  Session,
  playground,
} from "unreal-engine-typescript"

test("same seed generates the same editable level with stable landmark IDs", () => {
  const town = village(21),
    same = village(21),
    other = village(22)
  assert.deepEqual(town, same)
  assert.deepEqual(readLevel(saveLevel(town)), town)
  assert.notDeepEqual(town.actors, other.actors)
  const landmarks = (l) =>
    l.actors.filter((a) => ["cottage", "crystal", "tower", "fountain"].includes(a.kind))
  assert.deepEqual(landmarks(town), landmarks(other))
  assert.equal(new Set(town.actors.map((a) => a.id)).size, town.actors.length)
})

test("validation catches malformed actor data, duplicate IDs, limits and dangling model references", () => {
  const level = createLevel("Depot")
  const a = place(level, "player")
  const b = place(level, "cube")
  assert.throws(() => place(level, "player"), /player start/i)
  assert.throws(() => place(level, "sphere", { id: a.id }), /Duplicate/)
  assert.throws(() => place(level, "cube", { id: "sun" }), /reserved/)
  assert.throws(() => place(level, "tree", { dynamic: true }), /solid cubes/)
  assert.throws(() => place(level, "model", { model: "crane" }), /Choose a model/)
  assert.equal(level.actors.length, 2)
  for (const opts of [
    { scale: 0 },
    { name: " " },
    { yaw: Infinity },
    { location: [0, 0] },
    { location: [null, 2, 3] },
    { variant: 2.5 },
    { kind: "nope" },
    { shadows: "true" },
    { solid: 0 },
    { id: "landscape" },
    { id: a.id },
    { kind: "model", model: "crane" },
  ]) {
    assert.throws(() => validateLevel({ ...level, actors: [a, { ...b, ...opts }] }))
  }
  for (const opts of [
    { version: 2 },
    { seed: "43" },
    { actors: {} },
    { sun: NaN },
    { landscape: "sea" },
    { models: null },
    { models: { bad: {} } },
  ])
    assert.throws(() => validateLevel({ ...level, ...opts }))
  assert.throws(() => readLevel("not json"))
})

test("physics levels round trip and explain how to supply a solver", () => {
  const l = readLevel(saveLevel(playground()))
  assert.equal(l.actors.filter((a) => a.dynamic).length, 15)
  assert.throws(() => new Session(l), /physics-enabled/)
})
