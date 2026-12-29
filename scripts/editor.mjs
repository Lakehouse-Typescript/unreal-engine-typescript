import { physicsPath } from "./physics.mjs"
import { build } from "esbuild"
import { readFile, writeFile, chmod } from "node:fs/promises"
const read = (path) => readFile(path, "utf8")
const source = await read("editor/main.ts")
const injection = physicsPath ? "import {PhysicsWorld} from " + JSON.stringify(physicsPath) + ";" : ""
const bundle = await build({
  stdin: {
    contents: injection + source,
    resolveDir: process.cwd() + "/editor",
    sourcefile: "main.ts",
    loader: "ts",
  },
  define: physicsPath ? {} : { PhysicsWorld: "undefined" },
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  minify: true,
  legalComments: "inline",
  target: "es2022",
})
console.log(physicsPath ? "Built with optional 3D physics" : "Built with character physics")
const font = await readFile(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "base64",
)
const licenses = await Promise.all(
  ["@fontsource-variable/inter", "three", "lucide", "fflate"].map(
    async (name) => name + "\n" + (await read("node_modules/" + name + "/LICENSE")),
  ),
)
const css = (await read("editor/style.css")).replace("{{FONT}}", () => font)
const html = (await read("editor/index.html"))
  .replace("/* STYLE */", () => css)
  .replace("/* BUNDLE */", () => bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script"))
await writeFile(
  "dist/editor.html",
  html + "\n<!--\n" + licenses.join("\n\n").replaceAll("--", "–") + "\n-->\n",
)
await writeFile(
  "NOTICE",
  "World Studio and Apex GP include the following software, font and circuit licenses.\n\n" +
    licenses.join("\n\n") +
    "\n\n@fontsource/barlow-condensed\n" +
    (await read("node_modules/@fontsource/barlow-condensed/LICENSE")) +
    "\n\n@fontsource-variable/exo-2\n" +
    (await read("node_modules/@fontsource-variable/exo-2/LICENSE")) +
    "\n\nCircuit coordinates adapted from bacinger/f1-circuits\n" +
    (await read("CIRCUITS-LICENSE.md")),
)
await chmod("dist/cli.js", 0o755).catch((e) => {
  if (e.code !== "ENOENT") throw e
})
