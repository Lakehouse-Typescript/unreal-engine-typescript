#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { readLevel, saveLevel, type Level } from "./level.js"
import { LevelScene } from "./scene.js"
import { unrealBundle } from "./interchange.js"
import { village } from "./village.js"

const usage = `unreal-ts | Build and inspect TypeScript levels

Usage:
  unreal-ts demo [directory] [--seed 19]    Generate a village in build/demo
  unreal-ts check level.json               Print a JSON summary of a valid level
  unreal-ts race [file.html]                Create the offline racing game in build/racing.html
  unreal-ts editor [file.html] [level.json]  Create an offline editor in build/viewer.html
  unreal-ts export level.json directory    Save scene.glb and an Unreal Editor bundle

  -h, --help  Show this guide
  --version   Print the installed version

Example:
  unreal-ts demo ./village --seed 19`

async function load(path: string) {
  return readLevel(await readFile(path, "utf8"))
}

async function save(path: string, data: string | Uint8Array) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data)
}

async function emit(level: Level, dir: string, source?: string) {
  const scene = new LevelScene(level)
  try {
    const bundle = unrealBundle(scene.exportActors(), level.name)
    const snapshot = join(dir, source ? "scene.glb" : "village.glb")
    const files = Object.entries(bundle).map(([key, bytes]) => [join(dir, "unreal", key), bytes] as const)
    if (source) {
      if ([snapshot, ...files.map(([path]) => path)].some((path) => resolve(path) === resolve(source)))
        throw new Error("Choose an output directory separate from the source file")
    } else {
      await save(join(dir, "village.json"), saveLevel(level))
    }
    await save(snapshot, bundle["scene.glb"])
    for (const [path, bytes] of files) await save(path, bytes)
    console.log(
      `Saved ${level.name} (${level.actors.length} actors) to ${snapshot} and ${join(dir, "unreal")}`,
    )
  } finally {
    scene.dispose()
  }
}

async function editor(path: string, source?: string) {
  const template = new URL("./editor.html", import.meta.url)
  let html = await readFile(template, "utf8")
  if (source) {
    if (resolve(source) === resolve(path)) throw new Error("Choose a different HTML output file")
    const level = await load(source)
    const json = JSON.stringify(level).replaceAll("<", "\\u003c")
    const marker = "<!--LEVEL-->"
    if (!html.includes(marker)) throw new Error("The editor template needs a level slot")
    // A callback keeps literal $ sequences in user labels intact.
    html = html.replace(marker, () => `<script type="application/json" id="initial">${json}</script>`)
  }
  await save(path, html)
  console.log("Open " + resolve(path) + " in a WebGL 2 browser")
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === "--version") {
    const manifest = await readFile(new URL("../package.json", import.meta.url), "utf8")
    console.log(JSON.parse(manifest).version)
    return
  }
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      seed: { type: "string" },
    },
  })
  if (values.help || (!positionals.length && values.seed === undefined)) return console.log(usage)
  const [cmd, first, second, ...more] = positionals
  if (values.seed !== undefined && cmd !== "demo") throw new Error("Use --seed with demo")
  if (!more.length) {
    if (cmd === "check" && first && !second) {
      const level = await load(first)
      console.log(
        JSON.stringify({
          name: level.name,
          version: level.version,
          seed: level.seed,
          actors: level.actors.length,
          models: Object.keys(level.models).length,
          crystals: level.actors.filter((a) => a.kind === "crystal").length,
          playerStart: level.actors.find((a) => a.kind === "player")?.id ?? null,
        }),
      )
      return
    }
    if (cmd === "demo" && !second) {
      const seed = values.seed === undefined ? undefined : Number(values.seed)
      if (seed !== undefined && (!values.seed?.trim() || !Number.isSafeInteger(seed)))
        throw new Error("Choose an integer seed")
      return emit(village(seed), first ?? "build/demo")
    }
    if (cmd === "race" && !second) {
      const path = first ?? "build/racing.html"
      await save(path, await readFile(new URL("./racing.html", import.meta.url)))
      console.log("Open " + resolve(path) + " in a WebGL 2 browser")
      return
    }
    if (cmd === "editor") return editor(first ?? "build/viewer.html", second)
    if (cmd === "export" && first && second) return emit(await load(first), second, first)
  }
  throw new Error("Check the command and paths with unreal-ts --help")
}

main().catch((error) => {
  let message = error instanceof Error ? error.message : String(error)
  if (error instanceof TypeError && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS_")) {
    message = `${message.split(". To specify a positional argument")[0]}\nRun unreal-ts --help for usage.`
  }
  console.error("unreal-ts:", message)
  process.exitCode = 1
})
