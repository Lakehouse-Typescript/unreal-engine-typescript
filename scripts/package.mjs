import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { buildSync } from "esbuild"

const cwd = mkdtempSync(join(tmpdir(), "unreal-ts-consumer-"))
const path = (name) => join(cwd, name)
const run = (bin, args) =>
  execFileSync(bin, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
try {
  // test:package builds once before running this script.
  const [archive] = JSON.parse(
    execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", cwd], {
      encoding: "utf8",
    }),
  )
  const files = archive.files.map((entry) => entry.path)
  for (const name of [
    "dist/cli.js",
    "dist/index.js",
    "dist/index.d.ts",
    "dist/runtime.js",
    "dist/runtime.d.ts",
    "dist/editor.html",
    "dist/racing.html",
    "dist/racing.js",
    "dist/racing.d.ts",
    "CIRCUITS-LICENSE.md",
    "RACING.md",
    "examples/village.mjs",
    "LICENSE",
    "INTERCHANGE.md",
    "RUNTIME.md",
  ])
    assert.ok(files.includes(name), "Missing " + name)
  assert.ok(files.every((name) => !/^(build|scripts|node_modules|test|src)\//.test(name)))
  writeFileSync(path("package.json"), JSON.stringify({ private: true, type: "module" }))
  run("npm", [
    "install",
    "--prefer-offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    path(archive.filename),
  ])
  const cli = path("node_modules/.bin/unreal-ts")
  const src = `
import {createLevel,place,Session,LevelScene,writeGLB,saveLevel} from "unreal-engine-typescript"
import {Circuit, Race} from "unreal-engine-typescript/racing"
import {World,Character,VehicleDynamics,PeriodicSpline,DampedSpring,Suspension} from "unreal-engine-typescript/runtime"
const race = new Race(new Circuit("monza"), {gearbox:"manual", compound:"soft"})
const v = new VehicleDynamics({compound:"hard"})
const suspension = new Suspension()
const f = v.step(1/120,{speed:30,longitudinal:-9,lateral:6})
suspension.step(1/120,v.tyres,race.track,0,0,0)
const curve = new PeriodicSpline(20,[[0,0],[5,1],[10,-1]])
if(!(curve.sample(25).value === 1 && f.longitudinal<0 && suspension.pitch<0 && new DampedSpring().step(0.1,1)>0)) throw Error("Suspension and vehicle consumer failed")
race.input.throttle=1
race.step(120)
if(race.player.speed <= 0 || !race.shift(1)) throw Error("Race consumer failed")
const l = createLevel("Example")
place(l,"player")
place(l,"cube",{location:[300,0,0]})
const s = new Session(l)
s.input.forward=1
s.world.step(10)
const graph = new LevelScene(l)
const data = writeGLB(graph.exportActors())
graph.dispose()
const w = new World()
const player = w.spawn(Character)
if(!(s.player.location[0] > 0 && data[0] === 103 && player instanceof Character)) throw Error("Consumer failed")
console.log(saveLevel(l))
`
  writeFileSync(path("main.ts"), src)
  run(resolve("node_modules/.bin/tsc"), [
    "--strict",
    "--noEmit",
    "--module",
    "NodeNext",
    "--target",
    "es2022",
    "main.ts",
  ])
  writeFileSync(path("sample.json"), run(process.execPath, ["--input-type=module", "-e", src]))
  assert.equal(JSON.parse(run(cli, ["check", "sample.json"])).actors, 2)
  run(cli, ["export", "sample.json", "out"])
  assert.equal(readFileSync(path("out/scene.glb")).toString("ascii", 0, 4), "glTF")
  run(cli, ["race", "apex.html"])
  assert.match(readFileSync(path("apex.html"), "utf8"), /<title>Apex GP/)
  run(cli, ["editor", "example.html", "sample.json"])
  assert.match(readFileSync(path("example.html"), "utf8"), /id="initial"/)
  run(process.execPath, ["node_modules/unreal-engine-typescript/examples/village.mjs"])
  assert.equal(JSON.parse(run(cli, ["check", "build/demo/village.json"])).crystals, 5)
  const browser = buildSync({
    absWorkingDir: cwd,
    entryPoints: ["main.ts"],
    platform: "browser",
    format: "iife",
    bundle: true,
    write: false,
  })
  assert.ok(browser.outputFiles[0].contents.length > 0)
  const runtime = buildSync({
    absWorkingDir: cwd,
    entryPoints: ["unreal-engine-typescript/runtime"],
    platform: "browser",
    format: "esm",
    bundle: true,
    write: false,
    metafile: true,
  })
  assert.ok(!Object.keys(runtime.metafile.inputs).some((name) => name.includes("node_modules/three/")))
  console.log(
    `Installed ${archive.filename} (${archive.size} bytes). Verified types, Node, CLI, offline editor packaging and browser bundles.`,
  )
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
