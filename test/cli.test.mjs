import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { validateBytes } from "gltf-validator"
import { createLevel, place, saveLevel, readLevel } from "unreal-engine-typescript"

const cli = resolve("dist/cli.js")
function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), "unreal ts-"))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  const path = (name) => join(cwd, name)
  const level = createLevel("Field $& </script> <a>")
  place(level, "cube", { location: [120, 225, 31] })
  place(level, "player")
  writeFileSync(path("custom.json"), saveLevel(level))
  return {
    cwd,
    level,
    read: (name) => readFileSync(path(name), "utf8"),
    bytes: (name) => readFileSync(path(name)),
    run: (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" }),
  }
}

test("CLI check and export write a matching snapshot, manifest and reusable meshes", async (t) => {
  const { level, read, bytes, run } = workspace(t)
  assert.match(run("-h"), /unreal-ts export/)
  assert.deepEqual(JSON.parse(run("check", "custom.json")), {
    name: level.name,
    version: 1,
    seed: level.seed,
    actors: 2,
    models: 0,
    crystals: 0,
    playerStart: "player-1",
  })
  run("export", "custom.json", "artifacts/exchange")
  const dir = "artifacts/exchange/"
  const manifest = JSON.parse(read(dir + "unreal/manifest.json"))
  assert.equal(manifest.name, level.name)
  assert.deepEqual(manifest.actors.find((a) => a.id === "cube-1").location, level.actors[0].location)
  assert.deepEqual(bytes(dir + "scene.glb"), bytes(dir + "unreal/scene.glb"))
  for (const { mesh } of manifest.actors)
    if (mesh) {
      const report = await validateBytes(bytes(dir + "unreal/meshes/" + mesh + ".glb"))
      assert.equal(report.issues.numErrors, 0)
    }
  assert.match(read(dir + "unreal/import_level.py"), /import_level\(/)
  assert.match(read(dir + "unreal/README.txt"), /import_level\.py/)
})

test("CLI embeds a source level safely, preserving script-like labels and dollar signs", (t) => {
  const { run, read, level } = workspace(t)
  run("editor", "out/custom.html", "custom.json")
  const html = read("out/custom.html")
  const slot = html.match(/<script type="application\/json" id="initial">([\s\S]*?)<\/script>/)
  assert.ok(slot)
  assert.ok(!slot[1].includes("<"))
  assert.deepEqual(readLevel(slot[1]), level)
  run("editor")
  assert.equal(read("build/viewer.html"), readFileSync(resolve("dist/editor.html"), "utf8"))
})

test("CLI demo exports a seeded, valid village", async (t) => {
  const { run, bytes, read } = workspace(t)
  run("demo", "sample world", "--seed", "47")
  const level = readLevel(read("sample world/village.json"))
  assert.equal(level.seed, 47)
  const manifest = JSON.parse(read("sample world/unreal/manifest.json"))
  assert.deepEqual(
    manifest.actors.map((a) => a.id).sort(),
    ["landscape", "sun", ...level.actors.map((a) => a.id)].sort(),
  )
  const report = await validateBytes(bytes("sample world/village.glb"))
  assert.equal(
    report.issues.numErrors + report.issues.numWarnings,
    0,
    JSON.stringify(report.issues.messages.slice(0, 3)),
  )
  assert.ok(report.info.totalTriangleCount > 100)
})

test("CLI errors preserve the source and explain invalid arguments", (t) => {
  const { cwd, read } = workspace(t)
  const before = read("custom.json")
  writeFileSync(join(cwd, "bad.json"), "{}")
  for (const args of [
    ["check", "bad.json"],
    ["check", "missing.json"],
    ["editor", "custom.json", "custom.json"],
    ["demo", "--seed", "1.25"],
    ["check", "custom.json", "--seed", "2"],
    ["export", "custom.json"],
    ["wat"],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" })
    assert.equal(result.status, 1, args.join(" "))
    assert.match(result.stderr, /unreal-ts: /)
  }
  assert.equal(read("custom.json"), before)
})

test("CLI writes Apex GP to a standalone offline document", (t) => {
  const { run, read } = workspace(t)
  assert.match(run("race"), /racing.html/)
  const html = read("build/racing.html")
  assert.match(html, /<title>Apex GP/)
  assert.match(html, /Tomislav Bacinger/)
  assert.equal(html.match(/data:audio\/mpeg;base64,/g)?.length, 3)
  assert.doesNotMatch(
    html,
    /<script src=|<link rel="stylesheet"|{{DISPLAY}}|{{BODY}}|\/\* (?:BUNDLE|STYLE|MUSIC) \*\//,
  )
  run("race", "games/Monaco GP.html")
  assert.equal(read("games/Monaco GP.html"), html)
})
