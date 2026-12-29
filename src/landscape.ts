import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from "three"
import { randomSource, type Level } from "./level.js"

type Point = [number, number, number]
const tau = Math.PI * 2

/** One static triangle batch for the meadow, river, footpaths and distant skyline. */
export function landscape(level: Level) {
  const random = randomSource(level.seed)
  const pos: number[] = [],
    colors: number[] = []
  const temp = new Color()
  function tri(a: Point, b: Point, c: Point, color: string, light = 1) {
    pos.push(...a, ...b, ...c)
    temp.set(color).multiplyScalar(light)
    for (let i = 0; i < 3; i++) colors.push(temp.r, temp.g, temp.b)
  }
  function quad(a: Point, b: Point, c: Point, d: Point, color: string, light = 1) {
    tri(a, b, c, color, light)
    tri(a, c, d, color, light)
  }
  function rect(x: number, z: number, y: number, w: number, d: number, color: string, light = 1) {
    quad(
      [x - w / 2, y, z - d / 2],
      [x - w / 2, y, z + d / 2],
      [x + w / 2, y, z + d / 2],
      [x + w / 2, y, z - d / 2],
      color,
      light,
    )
  }
  function beam(x: number, z: number, y: number, w: number, d: number, h: number, color: string, light = 1) {
    rect(x, z, y + h, w, d, color, light)
    const a = x - w / 2,
      b = x + w / 2,
      c = z - d / 2,
      e = z + d / 2
    for (const [i, j, k, l] of [
      [a, c, a, e],
      [a, e, b, e],
      [b, e, b, c],
      [b, c, a, c],
    ])
      quad([i, y, j], [k, y, l], [k, y + h, l], [i, y + h, j], color, light * 0.9)
  }
  function disk(
    x: number,
    z: number,
    y: number,
    r: number,
    d: number,
    N: number,
    color: string,
    light = 1,
    angle = 0,
  ) {
    const ring: Point[] = []
    for (let j = 0; j < N; j++) {
      const a = (tau * j) / N,
        l = r * Math.cos(a),
        v = d * Math.sin(a)
      ring.push([
        x + l * Math.cos(angle) - v * Math.sin(angle),
        y,
        z + l * Math.sin(angle) + v * Math.cos(angle),
      ])
    }
    for (let j = 0; j < N; j++) tri([x, y, z], ring[(j + 1) % N], ring[j], color, light)
  }
  if (level.landscape === "plain") {
    rect(0, 0, -0.01, 240, 240, "#95ae89")
  } else {
    // Keep village ground at a constant height so the headless collision plane matches.
    const field = (x: number, z: number): Point => [x, -0.018, z]
    for (let x = -85; x < 85; x += 2)
      for (let z = -85; z < 85; z += 2) {
        const value = 0.985 + Math.sin(z * 0.96 + x * 0.58) * 0.045 + Math.sin(x * 0.33 - z * 0.58) * 0.04
        tri(field(x, z), field(x, z + 2), field(x + 2, z + 2), "#94bc5c", value + random() * 0.05)
        tri(field(x, z), field(x + 2, z + 2), field(x + 2, z), "#94bc5c", value + random() * 0.05)
      }
    // Snow caps follow the same radial profile as the peaks.
    for (let i = 0; i < 38; i++) {
      const t = (tau * i) / 38,
        r = 51 + random() * 18
      const x = Math.cos(t) * r,
        z = Math.sin(t) * r,
        h = 10 + random() * 21,
        w = 10 + random() * 14
      const peak: Point = [x + random() * 5, h, z + random() * 5]
      const base: Point[] = [],
        snow: Point[] = []
      for (let j = 0; j < 10; j++) {
        const a = (tau * j) / 10,
          dr = w * (0.7 + random() * 0.55),
          b: Point = [x + Math.cos(a) * dr, -1, z + Math.sin(a) * dr]
        base.push(b)
        const f = h > 19 ? 0.58 + random() * 0.27 : 1
        snow.push([b[0] * (1 - f) + peak[0] * f, b[1] * (1 - f) + h * f, b[2] * (1 - f) + peak[2] * f])
      }
      for (let j = 0; j < 10; j++) {
        const k = (j + 1) % 10
        if (h > 19) {
          quad(base[k], base[j], snow[j], snow[k], "#7594a3", 0.8 + random() * 0.36)
          tri(snow[k], snow[j], peak, "#fff9f0")
        } else tri(base[k], base[j], peak, "#759785", 0.85 + random() * 0.26)
      }
    }
    const paths = [
      [0, 0, 0, 24, 1.58],
      [0, 0, -12, -5, 1.35],
      [0, 0, 5, -8, 1.4],
      [0, 0, 12, -1.5, 1.4],
      [0, 0, -11, 5.5, 1.18],
      [0, 0, 13, 7, 1.18],
      [0, 0, -4, -10, 1.24],
    ]
    for (const [i, [x, z, u, v, width]] of paths.entries()) {
      const l = Math.hypot(x - u, z - v),
        a = Math.atan2(v - z, u - x)
      const edge = (sign: number, dist: number): Point => [
        x + Math.cos(a) * dist - Math.sin(a) * sign * width,
        0.001 * i,
        z + Math.sin(a) * dist + Math.cos(a) * sign * width,
      ]
      quad(edge(-1, 0), edge(1, 0), edge(1, l), edge(-1, l), "#e2bd88")
      for (let j = 0; j < l * 3; j++) {
        const along = random() * l
        for (const side of [-1, 1]) {
          const [ex, , ez] = edge(side, along)
          disk(
            ex,
            ez,
            0.009 + i * 0.0004 + j * 0.000001,
            0.14 + random() * 0.34,
            0.05 + random() * 0.25,
            6,
            "#e2bd88",
            1,
            a,
          )
        }
      }
    }
    disk(0, 0, 0.013, 4.58, 4.58, 42, "#e2bd88")
    // Hand-laid radial paving around the fountain.
    for (let i = 0; i < 5; i++) {
      const r = 2 + i * 0.5,
        n = Math.floor((r * tau) / 0.73)
      for (let j = 0; j < n; j++) {
        const a = ((j + i * 0.5) * tau) / n,
          b = a + tau / n
        const at = (t: number, d: number): Point => [d * Math.cos(t), 0.025, d * Math.sin(t)]
        quad(
          at(a + 0.007, r),
          at(b - 0.007, r),
          at(b - 0.007, r + 0.47),
          at(a + 0.007, r + 0.47),
          i === 4 ? "#cfae87" : "#eed4ad",
          0.85 + random() * 0.21,
        )
      }
    }
    const cottages = level.actors.filter((a) => a.kind === "cottage")
    for (let i = 0; i < 1400; i++) {
      const x = random() * 36 - 18,
        z = random() * 33 - 17
      if (Math.hypot(x, z) < 4.55) continue
      const paved = paths.some(([a, b, u, v, w]) => {
        const t = Math.max(
          0,
          Math.min(1, ((x - a) * (u - a) + (z - b) * (v - b)) / ((u - a) ** 2 + (v - b) ** 2)),
        )
        return Math.hypot(x - a - (u - a) * t, z - b - (v - b) * t) < w + 0.08
      })
      if (paved) {
        disk(
          x,
          z,
          0.015 + i * 0.000001,
          0.09 + random() * 0.24,
          0.06 + random() * 0.12,
          6,
          "#f2d49d",
          0.81 + random() * 0.25,
          random() * 3,
        )
        continue
      }
      if (
        (z > 10.8 && z < 14.7) ||
        cottages.some((a) => Math.hypot(x - a.location[1] / 100, z + a.location[0] / 100) < 4 * a.scale)
      )
        continue
      for (let j = 0; j < 4; j++) {
        const u = x + random() * 0.23,
          v = z + random() * 0.22,
          h = 0.055 + random() * 0.16
        const a = random() * tau,
          dx = 0.028 * Math.sin(a),
          dz = 0.028 * Math.cos(a)
        tri(
          [u - dx, -0.02, v - dz],
          [u + dx, -0.02, v + dz],
          [u + dx * 3, h, v + dz * 3],
          random() > 0.48 ? "#c6d956" : "#679641",
          1 + random() * 0.35,
        )
        if (j === 0 && random() < 0.23)
          disk(u, v, h - 0.025, 0.054, 0.054, 5, random() > 0.5 ? "#fff5cc" : "#ffbe4f", 1.3)
      }
    }
    // A shallow ford crosses the trail. The bridge is flush with the path.
    for (let i = -76; i < 76; i++) {
      const shore = (x: number, side: number, offset = 0): Point => [
        x,
        0.028 + offset,
        12.65 + Math.sin(x * 0.55) * 0.18 + side * (1.55 + Math.cos(x * 0.9) * 0.125),
      ]
      quad(shore(i, -1), shore(i, 1), shore(i + 1, 1), shore(i + 1, -1), "#42babe", 0.95 + random() * 0.09)
      for (const s of [-1, 1])
        quad(
          shore(i, s, 0.005),
          shore(i, s * 1.12, 0.005),
          shore(i + 1, s * 1.12, 0.005),
          shore(i + 1, s, 0.005),
          "#abcb86",
        )
      for (let j = 0; j < 6; j++)
        disk(
          i + random(),
          11.5 + random() * 2.33,
          0.039 + random() * 0.001,
          0.06 + random() * 0.46,
          0.012 + random() * 0.024,
          6,
          "#a3ecdf",
          0.75 + random() * 0.32,
        )
    }
    for (let i = 0; i < 17; i++)
      beam(0, 10.45 + i * 0.275, 0.044, 3.2 + random() * 0.12, 0.26, 0.035, "#b17443", 0.86 + random() * 0.3)
    for (const x of [-1.52, 1.52]) {
      for (const z of [10.5, 12.65, 14.8]) beam(x, z, 0, 0.18, 0.18, 0.93, "#76432e")
      for (const h of [0.39, 0.79]) beam(x, 12.65, h, 0.12, 4.54, 0.09, "#aa6235")
    }
  }
  const g = new BufferGeometry()
  g.setAttribute("position", new Float32BufferAttribute(pos, 3))
  g.setAttribute("color", new Float32BufferAttribute(colors, 3))
  g.computeVertexNormals()
  const mesh = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide }))
  mesh.name = "Landscape"
  mesh.receiveShadow = true
  return mesh
}
