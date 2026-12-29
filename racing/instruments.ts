import * as T from "three"
import type { RaceCar } from "../src/race.js"

/** Live wheel display at the cockpit's scale, in meters. */
export function instruments() {
  const canvas = document.createElement("canvas")
  canvas.width = 512
  canvas.height = 192
  const ctx = canvas.getContext("2d")!
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const screen = new T.Mesh(new T.PlaneGeometry(0.176, 0.066), new T.MeshBasicMaterial({ map }))
  screen.position.set(0, 0.032, 0.025)
  screen.visible = false
  let key = ""
  function update(p: RaceCar) {
    const speed = Math.round(p.speed * 3.6)
    const revs = Math.round((p.rpm - 7800) / 320)
    const next = [p.gear, speed, revs, Math.round(p.energy * 100)].join("/")
    if (key === next) return
    key = next
    ctx.fillStyle = "#111720"
    ctx.fillRect(0, 0, 512, 192)
    ctx.fillStyle = "#2e3b49"
    ctx.fillRect(183, 43, 145, 145)
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = "#fffcf8"
    ctx.font = "bold 125px Arial"
    ctx.fillText(String(p.gear), 256, 121)
    ctx.font = "bold 52px Arial"
    ctx.fillText(String(speed), 88, 95)
    ctx.fillStyle = "#48efd2"
    ctx.fillText(Math.round(p.energy * 100) + "%", 421, 95)
    ctx.font = "bold 21px Arial"
    ctx.fillStyle = "#b6c8d9"
    ctx.fillText("KM / H", 88, 146)
    ctx.fillText("ERS", 421, 146)
    for (let i = 0; i < 15; i++) {
      ctx.fillStyle = i >= revs ? "#2b374a" : i < 5 ? "#59fb84" : i < 10 ? "#ff3e28" : "#89c1ff"
      ctx.beginPath()
      ctx.arc(18 + i * 34, 20, 11, 0, Math.PI * 2)
      ctx.fill()
    }
    map.needsUpdate = true
  }
  return { screen, update }
}
