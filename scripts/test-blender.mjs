import { strict as assert } from "node:assert"
import { readFileSync, existsSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { validateBytes } from "gltf-validator"
import { chromium } from "playwright"
import { readLevel, LevelScene, importModel } from "unreal-engine-typescript"

const prop = process.argv[2] ?? "../blender-typescript/build/studio/robot-prop.glb"
const model = importModel(readFileSync(prop))
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_BIN ??
    ["/usr/bin/google-chrome", chromium.executablePath()].find((p) => existsSync(p)),
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
})
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1320, height: 850 } })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(pathToFileURL("build/viewer.html").href)
  await page.locator("#loading").waitFor({ state: "hidden" })
  await page.locator("#meshFile").setInputFiles(prop)
  await page.waitForFunction(() => document.querySelector("#actorName")?.value === "robot-prop")
  for (const [id, value] of [
    ["pos0", -310],
    ["pos1", 258],
    ["scale", 0.51],
    ["yaw", 0],
  ]) {
    await page.locator("#" + id).fill(String(value))
    await page.locator("#" + id).press("Enter")
  }
  await page.keyboard.press("q")
  await page.locator("#focus").click()
  await page.screenshot({ path: "build/blender-import.png" })
  async function download(fn) {
    const [file] = await Promise.all([page.waitForEvent("download"), fn()])
    return readFileSync(await file.path())
  }
  const lvl = readLevel((await download(() => page.locator("#save").click())).toString())
  assert.deepEqual(lvl.models[lvl.actors.at(-1).model].indices, model.indices)
  const stage = new LevelScene(lvl)
  const actor = stage.objects.get(lvl.actors.at(-1).id)
  assert.deepEqual(actor.position.toArray(), [2.58, 0, 3.1])
  assert.equal(actor.scale.x, 0.51)
  stage.dispose()
  const scene = await download(async () => {
    await page.locator("#export").click()
    await page.getByText("3D scene (.glb)", { exact: true }).click()
  })
  const report = await validateBytes(scene)
  assert.equal(report.issues.numWarnings + report.issues.numErrors, 0)
  assert.deepEqual(errors, [])
  console.log(
    "Imported, positioned, saved and re-exported the Blender robot in an offline browser.",
    model.indices.length / 3,
    "prop triangles,",
    report.info.totalTriangleCount,
    "total triangles.",
  )
} finally {
  await browser.close()
}
