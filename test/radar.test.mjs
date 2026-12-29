import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { build } from "esbuild"
import { physicsPath } from "../scripts/physics.mjs"
import { Circuit, Race } from "unreal-engine-typescript/racing"

async function loadRadar(peer) {
  const prefix = peer ? "import {PhysicsWorld} from " + JSON.stringify(peer) + ";\n" : ""
  const result = await build({
    stdin: {
      contents: prefix + readFileSync("racing/radar.ts", "utf8"),
      loader: "ts",
      resolveDir: resolve("racing"),
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "esm",
    define: peer ? {} : { PhysicsWorld: "undefined" },
  })
  return (
    await import(
      "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
    )
  ).Radar
}
for (const peer of physicsPath ? [undefined, physicsPath] : [undefined]) {
  test(
    "proximity warnings follow heading and ignore finished cars with " +
      (peer ? "physics rays" : "geometric fallback"),
    async () => {
      const Radar = await loadRadar(peer)
      const radar = new Radar()
      const race = new Race(new Circuit("monaco"))
      const neutral = { left: false, right: false, rear: false }
      const entrant = race.cars[1]
      for (const c of race.cars.slice(2)) c.finishTime = 45
      const target = race.player.actor
      target.location = [200, 500, 0]
      target.yaw = entrant.actor.yaw = 90
      for (const [x, y, expected] of [
        [500, 500, { left: true }],
        [-100, 500, { right: true }],
        [200, -550, { rear: true }],
        [200, 1400, {}],
      ]) {
        entrant.actor.location = [x, y, 0]
        assert.deepEqual(radar.sample(race), { ...neutral, ...expected })
      }
      entrant.actor.location = [500, 500, 0]
      entrant.actor.location[2] = 650
      assert.deepEqual(radar.sample(race), neutral)
      entrant.actor.location[2] = 0
      entrant.finishTime = 45
      assert.deepEqual(radar.sample(race), neutral)
    },
  )
}
