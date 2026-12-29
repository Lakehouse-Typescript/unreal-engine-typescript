import * as T from "three"
import type { TyreCompound } from "./vehicle.js"
import type { Print } from "./race-car-shapes.js"

export const wheel: Print = [0, 0, 1000, 1000]
export const numberPlate: Print = [1050, 20, 970, 690]
export const apex: Print = [0, 1030, 2020, 383]
export const veloce: Print = [0, 1450, 1980, 368]
export const micro: Print = [36, 1840, 1870, 165]
export const crest: Print = [1050, 744, 960, 247]

/** A single decal sheet per livery, drawn locally so it also works offline. */
export function makeDecals(number: number, compound: TyreCompound) {
  if (typeof document === "undefined") return
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 2048
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const c = ctx
  c.textBaseline = "middle"
  c.textAlign = "center"
  c.fillStyle = "#ffffff"

  function word(rect: Print, text: string, bold: number, skew: number, outline = 0) {
    const [x, y, w, h] = rect
    c.save()
    c.font = bold + ' 300px "Arial Black", "DejaVu Sans", sans-serif'
    const bounds = c.measureText(text)
    const height = bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent
    c.translate(x + w * 0.5, y + h * 0.5)
    c.transform(
      ((w - h * Math.abs(skew) - 2 * outline) * 0.975) / bounds.width,
      0,
      0,
      ((h - 2 * outline) * 0.93) / height,
      0,
      0,
    )
    c.transform(1, 0, -skew, 1, 0, 0)
    const offset = (bounds.actualBoundingBoxAscent - bounds.actualBoundingBoxDescent) / 2
    if (outline) {
      c.strokeStyle = "#16181e"
      c.lineJoin = "round"
      c.lineWidth = (2 * outline * height) / h
      c.strokeText(text, 0, offset)
    }
    c.fillText(text, 0, offset)
    c.restore()
  }
  word(numberPlate, String(number).padStart(2, "0"), 1000, 0.19, 24)
  word(apex, "APEX", 1000, 0.22)
  word(veloce, "V E L O C E", 900, 0.17)
  word(micro, "R A C I N G   •   D I V I S I O N", 800, 0.12)
  word(crest, "V / / R", 1000, 0.15)
  c.save()
  c.translate(500, 500)
  c.fillStyle = c.strokeStyle = { soft: "#ff3628", medium: "#ffc13b", hard: "#f5f8ff" }[compound]
  for (const a of [0, Math.PI]) {
    c.save()
    c.rotate(a)
    c.lineWidth = 8
    c.beginPath()
    c.arc(0, 0, 439, 0.65, Math.PI - 0.65)
    c.stroke()
    c.font = 'italic 1000 92px "Arial Black", "DejaVu Sans", sans-serif'
    const letters = a === 0 ? "V E L O C E" : "A P E X   " + compound[0].toUpperCase()
    for (let i = 0; i < letters.length; i++) {
      c.save()
      c.rotate((i - (letters.length - 1) / 2) * 0.116)
      c.fillText(letters[i], 0, -411)
      c.restore()
    }
    for (let j = 0; j < 4; j++) {
      c.rotate(0.053)
      c.fillRect(388, -44, 31, j === 0 ? 14 : 7)
    }
    c.restore()
  }
  c.restore()
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
