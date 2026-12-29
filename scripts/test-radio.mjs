import { strict as assert } from "node:assert"
import { existsSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"

// Unsigned 8-bit mono PCM. A long silent tail keeps slow software rendering from advancing the queue.
function silentWav(name) {
  const rate = 8000
  const samples = 30 * rate
  const buffer = Buffer.alloc(44 + samples)
  buffer.write("RIFF", 0)
  buffer.writeUInt32LE(36 + samples, 4)
  buffer.write("WAVEfmt ", 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(rate, 24)
  buffer.writeUInt32LE(rate, 28)
  buffer.writeUInt16LE(1, 32)
  buffer.writeUInt16LE(8, 34)
  buffer.write("data", 36)
  buffer.writeUInt32LE(samples, 40)
  buffer.fill(128, 44)
  return { name: name + ".wav", mimeType: "audio/wav", buffer }
}

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_BIN ??
    ["/usr/bin/google-chrome", chromium.executablePath(), "/usr/bin/chromium"].find(existsSync),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
})
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 960, height: 540 } })
  page.setDefaultTimeout(60000)
  const errors = []
  page.on("pageerror", (e) => errors.push(String(e)))
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  const id = (name) => page.locator("#" + name)
  const press = (key) => page.keyboard.press(key)
  const phase = (name) => page.locator('body[data-phase="' + name + '"]').waitFor()
  const panel = (open) => id("radioPanel").waitFor({ state: open ? "visible" : "hidden" })
  const player = id("radioPlayer")
  const track = (name) => page.locator("#radioList button").filter({ hasText: name })
  const playing = (name) =>
    page.waitForFunction((expected) => {
      const audio = document.querySelector("#radioPlayer")
      return (
        document.querySelector("#radioTitle").textContent.includes(expected) &&
        audio.readyState >= 2 &&
        !audio.paused &&
        audio.currentTime > 0
      )
    }, name)
  async function choose(...names) {
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), id("addMusic").click()])
    assert.ok(picker.isMultiple())
    assert.equal(await picker.element().getAttribute("id"), "radioFiles")
    await picker.setFiles(names.map(silentWav))
    for (const name of names) await track(name).waitFor()
  }

  await page.goto(pathToFileURL("build/racing.html").href)
  await id("loading").waitFor({ state: "hidden" })
  await id("radioButton").click()
  await panel(true)
  for (const title of ["Glass Coast", "Afterimage", "Night Ferry"]) {
    await track(title).click()
    await playing(title)
    assert.ok(Math.abs((await player.evaluate((a) => a.duration)) - 96) < 0.1)
  }
  await id("mirrorTracks").click()
  assert.match(await id("radioEmpty").textContent(), /Radio Mirror Park/)
  await choose("Park One", "Park Two")
  await playing("Park One")
  assert.equal(await id("radioStation").textContent(), "Radio Mirror Park")
  assert.equal(await id("keepStation").isChecked(), false)
  const saved = (value) =>
    page.waitForFunction((state) => {
      const checkbox = document.getElementById("keepStation")
      return checkbox.checked === state && !checkbox.disabled
    }, value)
  await id("keepStation").check()
  await saved(true)
  await id("localTracks").click()
  assert.equal(await track("Park One").count(), 0)
  await choose("Signal One", "Signal Two")
  await playing("Signal One")
  await id("radioNext").click()
  await playing("Signal Two")
  await id("radioPrev").click()
  await playing("Signal One")
  await track("Signal Two").click()
  await playing("Signal Two")
  // Let the browser emit a real ended event without waiting for a full track.
  await player.evaluate((audio) => {
    audio.currentTime = audio.duration - 0.15
  })
  await playing("Signal One")
  const initialVolume = await player.evaluate((a) => a.volume)
  await id("radioVolume").fill("37")
  await id("engineVolume").fill("68")
  assert.ok((await player.evaluate((a) => a.volume)) < initialVolume)
  assert.equal(await id("radioVolume").inputValue(), "37")
  assert.equal(await id("engineVolume").inputValue(), "68")
  await id("radioPlay").click()
  assert.ok(await player.evaluate((a) => a.paused))
  await press("b")
  await playing("Signal One")
  await id("radioClose").click()
  await panel(false)

  await id("start").click()
  await page.keyboard.down("w")
  await phase("driving")
  await press("2")
  await playing("Park One")
  await panel(false)
  await press("]")
  await playing("Park Two")
  await press("1")
  await playing("Night Ferry")
  await press("2")
  await playing("Park Two")
  await press("n")
  await panel(true)
  await page.screenshot({ path: "build/race-radio.jpg", quality: 90 })
  await press("n")
  await press("3")
  await playing("Signal One")
  await press("]")
  await playing("Signal Two")
  await press("[")
  await playing("Signal One")
  await press("n")
  await panel(true)
  await page.waitForFunction(() => Number(document.querySelector("#speed").textContent) > 15)
  await choose("Signal Three")
  await playing("Signal Three")
  await press("Escape")
  await panel(false)
  await phase("driving")
  await page.keyboard.up("w")
  await press("m")
  assert.ok(await player.evaluate((a) => a.muted || a.volume === 0))
  await press("m")
  assert.ok(await player.evaluate((a) => !a.muted && a.volume > 0))
  await press("p")
  await phase("paused")
  assert.ok(await player.evaluate((a) => a.paused))
  await press("p")
  await phase("driving")
  await playing("Signal Three")
  await press("b")
  assert.ok(await player.evaluate((a) => a.paused))
  await press("p")
  await phase("paused")
  const frozen = await id("clock").textContent()
  await press("p")
  await phase("driving")
  await page.waitForFunction((time) => document.querySelector("#clock").textContent !== time, frozen)
  assert.ok(await player.evaluate((a) => a.paused), "Resume should respect a manually paused track")
  await page.reload()
  await id("loading").waitFor({ state: "hidden" })
  await saved(true)
  assert.ok(await player.evaluate((a) => a.paused), "Saved music should wait for user input")
  await press("2")
  await playing("Park One")
  await press("n")
  assert.equal(await track("Park Two").count(), 1)
  await id("keepStation").uncheck()
  await saved(false)
  await playing("Park One")
  await id("keepStation").check()
  await saved(true)
  await id("clearStation").click()
  await saved(false)
  await id("radioEmpty").waitFor()
  assert.ok(await player.evaluate((a) => a.paused && !a.hasAttribute("src")))
  await page.reload()
  await id("loading").waitFor({ state: "hidden" })
  await press("2")
  await panel(true)
  await saved(false)
  await id("radioEmpty").waitFor()
  assert.equal(await track("Park One").count(), 0)
  assert.equal(await id("mirrorTracks").getAttribute("aria-pressed"), "true")
  await choose("Unsaved")
  await playing("Unsaved")
  await page.evaluate(() => {
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw new DOMException("Storage unavailable", "SecurityError")
      },
    })
  })
  await id("keepStation").click()
  await saved(false)
  await id("stationNotice").waitFor()
  await playing("Unsaved")
  await id("clearStation").click()
  await id("radioEmpty").waitFor()
  assert.deepEqual(errors, [])
  console.log(
    "Offline radio passed. Verified station switching while driving, saved files, clearing, storage fallback, wrap, volume, mute and race pause.",
  )
} finally {
  await browser.close()
}
