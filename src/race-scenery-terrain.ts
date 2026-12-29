import * as T from "three"
import type { Circuit } from "./circuit.js"

export type GroundHeight = (x: number, z: number) => number

/**
 * Raise a strip of land around the road. Each nearby carriageway also puts
 * a ceiling on the terrain, keeping the lower road clear where streets double
 * back below the climb to Casino Square.
 */
export function addTerrain(root: T.Group, track: Circuit, shore: GroundHeight): GroundHeight {
  const city = track.layout === "monaco"
  const cell = city ? 6 : 10
  const radius = city ? 88 : 155
  const sections = Array.from({ length: track.sections }, (_, i) =>
    track.sample((i * track.length) / track.sections),
  )
  const xs = sections.map((p) => p.x),
    zs = sections.map((p) => p.z)
  const left = Math.floor((Math.min(...xs) - radius) / cell) * cell
  const top = Math.floor((Math.min(...zs) - radius) / cell) * cell
  const width = 1 + Math.ceil((Math.max(...xs) + radius - left) / cell)
  const rows = 1 + Math.ceil((Math.max(...zs) + radius - top) / cell)
  const hill = new Float32Array(width * rows)
  const ceiling = new Float32Array(width * rows).fill(Infinity)
  const apron = track.barrier + 1.5 * cell
  for (const p of sections) {
    const start = Math.ceil((p.x - radius - left) / cell)
    const end = Math.floor((p.x + radius - left) / cell)
    const low = p.y - Math.abs(Math.tan(p.bank)) * (track.barrier + 1) - 0.13
    for (let j = Math.ceil((p.z - radius - top) / cell); j <= (p.z + radius - top) / cell; j++) {
      const dz = top + j * cell - p.z
      for (let i = start; i <= end; i++) {
        const dx = left + i * cell - p.x
        const r = Math.sqrt(dx * dx + dz * dz)
        if (r > radius) continue
        const k = j * width + i
        const d = Math.max(0, r - apron)
        const f = d / (radius - apron)
        hill[k] = Math.max(hill[k], p.y * (1 - f * f * (3 - 2 * f)))
        ceiling[k] = Math.min(ceiling[k], low + d * (city ? 1.5 : 0.3))
      }
    }
  }
  const positions: number[] = [],
    triangles: number[] = []
  const vertex = new Int32Array(hill.length).fill(-1)
  function index(k: number) {
    if (vertex[k] < 0) {
      vertex[k] = positions.length / 3
      positions.push(left + (k % width) * cell, hill[k], top + Math.floor(k / width) * cell)
    }
    return vertex[k]
  }
  for (let k = 0; k < hill.length; k++) {
    const x = left + (k % width) * cell,
      z = top + Math.floor(k / width) * cell
    hill[k] = Math.max(0, Math.min(hill[k], ceiling[k], shore(x, z))) - 0.055
    if (k <= width || k % width === 0) continue
    const a = k - width - 1,
      b = k - width,
      c = k - 1
    if (Math.max(hill[a], hill[b], hill[c], hill[k]) <= -0.054) continue
    triangles.push(index(a), index(c), index(k), index(a), index(k), index(b))
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(triangles)
  geometry.computeVertexNormals()
  const land = new T.Mesh(geometry, new T.MeshLambertMaterial({ color: city ? 0x928d7c : 0x649144 }))
  land.name = "Embankments"
  land.receiveShadow = true
  root.add(land)

  // Retaining walls meet the exact outer vertices of every road section.
  // The lower edge extends through the hills to the underlying ground plane.
  const sides: number[] = [],
    faces: number[] = []
  for (const side of [-1, 1]) {
    for (let i = 0; i <= track.sections; i++) {
      const p = track.sample((i * track.length) / track.sections, side * (track.barrier + 0.5))
      const k = sides.length / 3
      sides.push(p.x, p.y, p.z, p.x, -0.11, p.z)
      if (i && (p.y > 0 || sides[3 * (k - 2) + 1] > 0)) faces.push(k - 2, k - 1, k + 1, k - 2, k + 1, k)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute("position", new T.Float32BufferAttribute(sides, 3))
  g.setIndex(faces)
  g.computeVertexNormals()
  const walls = new T.Mesh(
    g,
    new T.MeshLambertMaterial({ color: city ? 0xb9ae9b : 0x576b42, side: T.DoubleSide }),
  )
  walls.name = "Retaining walls"
  walls.receiveShadow = true
  root.add(walls)

  // Evaluate the same triangle used for rendering, including at the diagonal.
  return (x, z) => {
    const u = (x - left) / cell,
      v = (z - top) / cell
    const i = Math.floor(u),
      j = Math.floor(v)
    if (i < 0 || j < 0 || i + 1 >= width || j + 1 >= rows) return -0.055
    const k = j * width + i
    const tx = u - i,
      tz = v - j
    const a = hill[k],
      b = hill[k + 1],
      c = hill[k + width],
      d = hill[k + width + 1]
    return tx < tz ? a + tz * (c - a) + tx * (d - c) : a + tx * (b - a) + tz * (d - b)
  }
}
