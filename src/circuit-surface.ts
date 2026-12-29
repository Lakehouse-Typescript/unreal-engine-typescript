import type { Circuit } from "./circuit.js"

type Surface = "Asphalt" | "White" | "Red" | "Runoff"

interface Strip {
  left: number
  right: number
  surface: Surface
  /** Heights above the banked road, starting at the near left corner. */
  heights: [number, number, number, number]
}

/** Scene and replay share every edge and ridge, including tapered kerb ends. */
export function roadSection(track: Circuit, i: number) {
  const s = (i * track.length) / track.sections
  const t = ((i + 1) * track.length) / track.sections
  const tunnel = track.layout === "monaco" && s > 1490 && s < 1800
  const w = track.halfWidth,
    edge = w - 0.13
  const crest = w + track.kerbWidth / 2
  const a = track.kerb(s, crest) * track.kerbHeight
  const b = track.kerb(t, crest) * track.kerbHeight
  const strips: Strip[] = []
  function add(left: number, right: number, surface: Surface, heights: Strip["heights"] = [0, 0, 0, 0]) {
    if (left > right) {
      const [a, b, c, d] = heights
      strips.push({ left: right, right: left, surface, heights: [b, a, d, c] })
    } else strips.push({ left, right, surface, heights })
  }
  // Subdivide across the camber too. A broad twisted quad cuts corners
  // vertically on a steep downhill hairpin.
  const tight = Math.abs(track.sample((s + t) / 2).curvature) > 0.024
  for (const side of [-1, 1]) {
    if (tight) {
      add(0, (side * edge) / 2, "Asphalt")
      add((side * edge) / 2, side * edge, "Asphalt")
    } else add(0, side * edge, "Asphalt")
    add(side * edge, side * w, "White")
    const outside = side * (track.barrier + 0.5)
    if (a > 1e-8 || b > 1e-8) {
      const color = i % 2 ? "Red" : "White"
      const x = side * crest,
        outer = side * (w + track.kerbWidth)
      add(side * w, x, color, [0, a, b, 0])
      add(x, outer, color, [a, 0, 0, b])
      add(outer, outside, "Runoff")
    } else add(side * w, outside, "Asphalt")
  }
  return { s, t, strips, tunnel }
}
