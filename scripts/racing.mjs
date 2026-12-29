import { physicsPath } from "./physics.mjs"
import { build } from "esbuild"
import { readFile, writeFile, mkdir } from "node:fs/promises"

const read = (path) => readFile(path, "utf8")
const font = (file) => readFile("node_modules/" + file + ".woff2", "base64")
const radar = physicsPath ? "import { PhysicsWorld } from " + JSON.stringify(physicsPath) + ";\n" : ""
const bundle = await build({
  plugins: [
    {
      name: "physics",
      setup(ctx) {
        ctx.onLoad({ filter: /[/\\]racing[/\\]radar\.ts$/ }, async ({ path }) => ({
          loader: "ts",
          contents: radar + (await read(path)),
        }))
      },
    },
  ],
  define: physicsPath ? {} : { PhysicsWorld: "undefined" },
  entryPoints: ["racing/main.ts"],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  minify: true,
  legalComments: "inline",
  target: "es2022",
})
const licenses = await Promise.all(
  ["@fontsource/barlow-condensed", "@fontsource-variable/exo-2", "three", "lucide"].map(
    async (name) => name + "\n" + (await read("node_modules/" + name + "/LICENSE")),
  ),
)
licenses.push("Circuit coordinates adapted from bacinger/f1-circuits\n" + (await read("CIRCUITS-LICENSE.md")))
const display = await font("@fontsource/barlow-condensed/files/barlow-condensed-latin-900-italic")
const body = await font("@fontsource-variable/exo-2/files/exo-2-latin-wght-normal")
const css = (await read("racing/style.css")).replace("{{DISPLAY}}", display).replace("{{BODY}}", body)
const songs = await Promise.all(
  ["Glass Coast", "Afterimage", "Night Ferry"].map(async (title) => {
    const name = title.toLowerCase().replaceAll(" ", "-")
    const data = await readFile("racing/music/" + name + ".mp3", "base64")
    return { title, source: "data:audio/mpeg;base64," + data }
  }),
)
const html = (await read("racing/index.html"))
  .replace("/* MUSIC */", () => JSON.stringify(songs))
  .replace("/* STYLE */", () => css)
  .replace("/* BUNDLE */", () => bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script"))
await mkdir("dist", { recursive: true })
await writeFile(
  "dist/racing.html",
  html + "\n<!--\n" + licenses.join("\n\n").replaceAll("--", "–") + "\n-->\n",
)
