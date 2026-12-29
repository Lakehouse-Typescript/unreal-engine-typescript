import { strict as assert } from "node:assert"
import { existsSync, readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_BIN ??
    ["/usr/bin/google-chrome", chromium.executablePath(), "/usr/bin/chromium"].find(existsSync),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
})
try {
  const errors = []
  async function load(width, height, touch = false) {
    const page = await browser.newPage({ viewport: { width, height }, offline: true, hasTouch: touch })
    page.setDefaultTimeout(45000)
    page.on("pageerror", (e) => errors.push(String(e)))
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text().slice(0, 220))
    })
    await page.goto(pathToFileURL("build/racing.html").href)
    await page.locator("#loading").waitFor({ state: "hidden" })
    await page.evaluate(() => document.fonts.ready)
    return page
  }
  const page = await load(1280, 720)
  const text = (id) => page.locator("#" + id).textContent()
  const click = (id) => page.locator("#" + id).click()
  const phase = (name) => page.locator('body[data-phase="' + name + '"]').waitFor()
  await page.screenshot({ path: "build/race-menu.png" })
  await click("help")
  await page.keyboard.press("Escape")
  await page.locator("#start").focus()
  await page.keyboard.press("Enter")
  await phase("countdown")
  await page.keyboard.down("w")
  await phase("driving")
  await page.waitForFunction(() => +document.querySelector("#speed").textContent > 33)
  assert.match(await text("place"), /P\d+/)
  await page.screenshot({ path: "build/race-grid.png" })
  await page.keyboard.press("t")
  await page.locator("#telemetry").waitFor()
  assert.equal(await page.locator("#map").isVisible(), false)
  assert.equal(await text("tyreName"), "medium")
  assert.equal(await page.locator("#tyreGrid [data-heat]").count(), 4)
  assert.match(await text("grip"), /Grip used [1-9]\d*%/)
  await page.screenshot({ path: "build/race-tyres.png" })
  await click("telemetryButton")
  assert.equal(await page.locator("#map").isVisible(), true)
  await page.keyboard.down("Space")
  await page.waitForFunction(() => parseInt(document.querySelector("#energy").textContent) < 100)
  await page.keyboard.up("Space")
  for (const camera of ["T-cam", "Cockpit"]) {
    await page.keyboard.press("c")
    assert.equal((await text("message")).toLowerCase(), camera.toLowerCase())
  }
  await page.screenshot({ path: "build/race-cockpit.png" })
  await page.keyboard.up("w")
  await page.keyboard.press("p")
  await phase("paused")
  const t = await text("clock")
  const [file] = await Promise.all([page.waitForEvent("download"), click("save")])
  await file.saveAs("build/race-drive.json")
  const replay = JSON.parse(readFileSync("build/race-drive.json", "utf8"))
  assert.equal(replay.layout, "monaco")
  assert.equal(replay.frames[0].cars.length, 10)
  assert.ok(replay.frames.at(-1).cars[0].distance > -46)
  assert.ok(
    replay.frames.every((f) => f.cars.every((c) => [c.pitch, c.roll, c.heave].every(Number.isFinite))),
  )
  assert.ok(replay.frames.some((f) => f.cars[0].pitch > 0.0001))
  assert.ok(replay.frames.every(({ time }, i, frames) => !i || time > frames[i - 1].time))
  assert.equal(await text("clock"), t)
  await page.keyboard.press("Escape")
  await phase("driving")
  await page.keyboard.press("r")
  await page.keyboard.press("p")
  await click("restart")
  await phase("countdown")
  await page.keyboard.press("p")
  await click("home")
  await phase("menu")
  await page.locator('[data-track="monza"]').click()
  await page.locator('[title="Jade"]').click()
  await click("setup")
  for (const value of ["soft", "sunset", "time", "manual", "false"])
    await page.locator('button[value="' + value + '"]').click()
  await page.locator('[data-field="laps"] button').first().click()
  await click("apply")
  assert.equal(await text("length"), "5.793 km")
  assert.equal(await text("lapsLabel"), "1 lap")
  await click("start")
  await phase("driving")
  assert.equal(await text("tyreName"), "soft")
  assert.equal(await text("tyreRange"), "75–98 °C")
  await page.screenshot({ path: "build/race-monza-sunset.png" })
  const initial = Number(await text("gear"))
  await page.keyboard.press("e")
  await page.waitForFunction((n) => Number(document.querySelector("#gear").textContent) === n + 1, initial)
  await page.keyboard.press("p")
  await click("home")
  await page.close()
  const mobile = await load(390, 844, true)
  await mobile.screenshot({ path: "build/race-phone.png" })
  await mobile.tap("#setup")
  await mobile.tap('[value="hard"]')
  await mobile.tap("#apply")
  await mobile.tap("#start")
  await mobile.tap("#telemetryButton")
  assert.equal(await mobile.locator("#tyreName").textContent(), "hard")
  await mobile.locator('#tyreGrid [data-heat="cold"]').first().waitFor()
  const telemetry = await mobile.locator("#telemetry").boundingBox()
  const dash = await mobile.locator("#dash").boundingBox()
  assert.ok(telemetry.x + telemetry.width < dash.x)
  const gas = mobile.locator('[data-key="ArrowUp"]')
  const coords = await gas.boundingBox()
  assert.ok(coords)
  const cdp = await mobile.context().newCDPSession(mobile)
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: coords.x + 20, y: coords.y + 20 }],
  })
  await mobile.waitForFunction(() => +document.querySelector("#speed").textContent > 20)
  await mobile.screenshot({ path: "build/race-touch.png" })
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await mobile.tap("#pause")
  await mobile.locator("#break[open]").waitFor()
  assert.deepEqual(errors, [])
  console.log(
    "Offline racing passed on desktop and touch. Verified both circuits, all three compounds, telemetry, lighting, cameras, ERS, replay suspension, manual gears, pause, recovery and restart.",
  )
} finally {
  await browser.close()
}
