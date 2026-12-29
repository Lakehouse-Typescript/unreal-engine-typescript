import { strict as assert } from "node:assert"
import { existsSync, readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"
import { chromium } from "playwright"
import { unzipSync } from "fflate"
import { validateBytes } from "gltf-validator"
import { BoxGeometry, Mesh, MeshBasicMaterial } from "three"
import { readLevel, writeGLB, createLevel, place, saveLevel } from "unreal-engine-typescript"

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_BIN ??
    ["/usr/bin/google-chrome", chromium.executablePath(), "/usr/bin/chromium"].find((p) => existsSync(p)),
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
})
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on("pageerror", (e) => errors.push(String(e)))
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  page.setDefaultTimeout(14000)
  const id = (name) => page.locator("#" + name)
  const click = (name) => id(name).click()
  const menu = (label) => page.getByRole("menuitem", { name: label, exact: true }).click()
  async function download(action) {
    const [d] = await Promise.all([page.waitForEvent("download"), action()])
    return readFileSync(await d.path())
  }
  async function set(name, value) {
    await id(name).fill(String(value))
    await id(name).press("Enter")
  }
  async function load(l) {
    await id("levelFile").setInputFiles({
      name: "sample.json",
      mimeType: "application/json",
      buffer: Buffer.from(saveLevel(l)),
    })
    await page.waitForFunction(
      (name) =>
        document.querySelector("dialog").open || document.querySelector("#levelName").textContent === name,
      l.name,
    )
    if (await page.locator("dialog").isVisible()) await page.locator("dialog .primary").click()
    await page.waitForFunction((name) => document.querySelector("#levelName").textContent === name, l.name)
  }
  await page.goto(pathToFileURL("build/viewer.html").href)
  await id("loading").waitFor({ state: "hidden" })
  await page.screenshot({ path: "build/desktop.png" })
  assert.equal(await id("actorName").inputValue(), "Village Fountain")
  const original = await id("viewport").screenshot()
  assert.ok(original.length > 80000)
  await page.keyboard.press("w")
  await page.mouse.move(765, 504)
  await page.mouse.down()
  await page.mouse.move(901, 504, { steps: 5 })
  await page.mouse.up()
  assert.ok(Number(await id("pos1").inputValue()) > 250)
  await click("undo")
  assert.equal(await id("pos1").inputValue(), "0")
  await page.keyboard.press("q")
  await click("play")
  await id("stop").waitFor({ state: "visible" })
  await page.waitForFunction(() => document.querySelector("canvas").width === 1440)
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
  await page.screenshot({ path: "build/play.png" })
  await page.keyboard.down("w")
  await page.waitForFunction(() => document.querySelector("#score").textContent === "1 / 5")
  await page.keyboard.up("w")
  await page.keyboard.press("Space")
  await page.keyboard.press("Escape")
  assert.equal(await id("actorName").inputValue(), "Village Fountain")
  const level = readLevel((await download(() => click("save"))).toString())
  assert.equal(level.actors.filter((a) => a.kind === "crystal").length, 5)
  await id("search").fill("Baker")
  await page.getByRole("button", { name: "Baker's Cottage", exact: true }).click()
  await id("pos0").fill("341")
  await id("pos1").click()
  assert.equal(await page.evaluate(() => document.activeElement.id), "pos1")
  await id("pos1").fill("-791")
  const pending = readLevel((await download(() => page.keyboard.press("Control+s"))).toString())
  assert.deepEqual(pending.actors.find((a) => a.name === "Baker's Cottage").location, [341, -791, 0])
  await click("undo")
  await click("undo")
  await set("pos1", -790)
  assert.equal(await id("pos1").inputValue(), "-790")
  await click("undo")
  assert.equal(await id("pos1").inputValue(), "-800")
  await click("redo")
  assert.equal(await id("pos1").inputValue(), "-790")
  await id("search").fill("")
  await set("actorName", "Timber House")
  await set("yaw", 30)
  await set("scale", 1.05)
  await click("cast")
  await click("solid")
  await click("more")
  await menu("Duplicate")
  assert.equal(await id("actorName").inputValue(), "Timber House copy")
  await page.keyboard.press("Delete")
  await click("undo")
  await click("redo")
  await click("add")
  await menu("Cube")
  await set("pos2", 160)
  assert.equal(await id("actorName").inputValue(), "Cube")
  const custom = readLevel((await download(() => click("save"))).toString())
  const house = custom.actors.find((a) => a.name === "Timber House")
  assert.deepEqual(house.location, [340, -790, 0])
  assert.equal(house.solid || house.shadows, false)
  assert.equal(house.scale, 1.05)
  assert.equal(house.yaw, 30)
  assert.equal(custom.actors.length, level.actors.length + 1)
  assert.equal(custom.actors.at(-1).location[2], 160)
  await click("snap")
  await click("grid")
  await click("camera")
  await menu("Overhead")
  await click("shade")
  await menu("Wireframe")
  assert.notDeepEqual(await id("viewport").screenshot(), original)
  await click("shade")
  await menu("Lit")
  await click("grid")
  await click("axis")
  const model = writeGLB([
    {
      name: "Block",
      id: "block",
      object: new Mesh(new BoxGeometry(), new MeshBasicMaterial({ color: 0xe33222 })),
    },
  ])
  await click("add")
  await menu("Import GLB…")
  await id("meshFile").setInputFiles({
    name: "Block.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from(model),
  })
  await page.waitForFunction(() => document.getElementById("actorName")?.value === "Block")
  assert.equal(await id("solid").isChecked(), false)
  await click("focus")
  const tiny = createLevel("Test yard")
  place(tiny, "player", { location: [-470, 0, 0] })
  place(tiny, "crystal", { location: [-355, 0, 0] })
  place(tiny, "cottage", { yaw: 180 })
  await load(tiny)
  await click("play")
  await page.keyboard.down("w")
  await id("interact").waitFor({ state: "visible" })
  await page.waitForFunction(() => document.querySelector("#score").textContent === "1 / 1")
  await page.keyboard.up("w")
  await page.keyboard.press("e")
  await page.waitForFunction(() => document.querySelector("#interact").textContent.includes("Close door"))
  await click("stop")
  const bytes = await download(async () => {
    await click("export")
    await menu("3D scene (.glb)")
  })
  assert.equal((await validateBytes(bytes)).issues.numErrors, 0)
  const zip = await download(async () => {
    await click("export")
    await menu("Unreal Editor bundle")
  })
  const files = unzipSync(zip)
  assert.ok(files["import_level.py"] && files["verify_level.py"] && files["scene.glb"])
  const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]))
  assert.equal(manifest.name, tiny.name)
  assert.equal(manifest.actors.length, tiny.actors.length + 2)
  await click("project")
  const yard = page.getByRole("menuitem", { name: "Physics Yard", exact: true })
  if (await yard.count()) {
    await yard.click()
    await page.waitForFunction(() => document.querySelector("#levelName").textContent === "Physics Yard")
    await page.getByRole("button", { name: "Amber", exact: true }).click()
    assert.equal(await id("dynamic").isChecked(), true)
    await click("play")
    await page.getByText("Push the balls into the blocks", { exact: true }).waitFor({ state: "visible" })
    await page.waitForFunction(() => document.querySelector("canvas").width === 1440)
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    )
    await page.screenshot({ path: "build/physics.png" })
    await page.keyboard.down("w")
    await id("mission").waitFor({ state: "hidden" })
    await page.keyboard.up("w")
    await click("stop")
    assert.equal(await id("pos2").inputValue(), "305")
  }
  await page.reload()
  await id("loading").waitFor({ state: "hidden" })
  await page.setViewportSize({ width: 390, height: 820 })
  await page.waitForFunction(() => document.querySelector("canvas").width === 390)
  await page.screenshot({ path: "build/mobile.png" })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await click("showLeft")
  await page.getByRole("button", { name: "Clock Tower", exact: true }).click()
  await click("showRight")
  assert.equal(await id("actorName").inputValue(), "Clock Tower")
  await page.mouse.click(40, 300)
  await click("play")
  await id("stick").waitFor({ state: "visible" })
  await click("jump")
  await click("stop")
  const app = await browser.newPage({ offline: true, deviceScaleFactor: 2 })
  app.on("pageerror", (e) => errors.push(e.message))
  const src = await build({
    write: false,
    bundle: true,
    platform: "browser",
    stdin: {
      resolveDir: process.cwd(),
      contents: `
    import {createLevel,place,play} from "unreal-engine-typescript"
    const l=createLevel()
    place(l,"player")
    window.game=play(l,document.querySelector("canvas"))
  `,
    },
  })
  await app.setContent('<canvas width="80" height="44"></canvas>')
  await app.addScriptTag({ content: src.outputFiles[0].text })
  await app.waitForFunction(() => window.game.session.world.frame > 3)
  assert.deepEqual(
    await app.locator("canvas").evaluate((c) => [c.width, c.height, c.clientWidth, c.clientHeight]),
    [160, 88, 80, 44],
  )
  await app.evaluate(() => window.game.stop())
  assert.deepEqual(
    await app.locator("canvas").evaluate((c) => [c.width, c.height, c.style.width, c.style.height]),
    [80, 44, "", ""],
  )
  await app.close()
  assert.deepEqual(errors, [])
  console.log(
    "Offline desktop and mobile checks passed for gameplay, edits, history, GLB import, save, reload, and both exports.",
  )
} finally {
  await browser.close()
}
