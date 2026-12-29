import * as T from "three"
import type { Circuit } from "./circuit.js"
import { randomSource } from "./level.js"
import type { GroundHeight } from "./race-scenery-terrain.js"
import { Batch, tau, type Point } from "./race-scenery-mesh.js"

type Random = () => number
const pines = [0x527849, 0x4b6d43, 0x466943, 0x6b8843]
const leaves = [0x6b8947, 0x82a352, 0x5d893d, 0x477144, 0x8fa755]

// A repeating spray of leaves breaks up the silhouettes. The crowns themselves
// are solid, colored geometry so replay exporters can use them without textures.
function leafMap() {
  const size = 256,
    pixels = new Uint8Array(size * size * 4),
    random = randomSource(1804)
  for (let i = 0; i < 365; i++) {
    const x = random() * size,
      y = random() * size,
      shade = 0.4 + random() * 0.44
    for (let j = 0; j < 27; j++) {
      const angle = tau * random(),
        u = Math.cos(angle),
        v = Math.sin(angle)
      const radius = random() * 12,
        cx = Math.round(x + radius * u),
        cy = Math.round(y + radius * v)
      const tone = Math.min(1, shade + 0.28 * random())
      for (let dx = -3; dx <= 3; dx++)
        for (let dy = -3; dy <= 3; dy++) {
          if (((dx * u + dy * v) / 2.89) ** 2 + ((dx * v - dy * u) / 1.31) ** 2 > 1) continue
          const k = 4 * (((cy + dy + size) % size) * size + ((cx + dx + size) % size))
          pixels[k] = 255 * tone
          pixels[k + 1] = 249 * tone
          pixels[k + 2] = 238 * tone
          pixels[k + 3] = 255
        }
    }
  }
  // Reserve the origin for solid bark, flowers and planters.
  for (const x of [0, 1, size - 2, size - 1])
    for (const y of [0, 1, size - 2, size - 1]) pixels.fill(255, 4 * (x + size * y), 4 * (x + size * y + 1))
  const map = new T.DataTexture(pixels, size, size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

export class FoliageBatch extends Batch {
  readonly material = new T.MeshLambertMaterial({
    map: leafMap(),
    vertexColors: true,
    side: T.DoubleSide,
    alphaTest: 0.48,
    alphaToCoverage: true,
  })
  readonly variation = randomSource(202)
  private readonly corners: Point[] = []
  override triangle(a: Point, b: Point, c: Point, paint: number, tone = 1) {
    this.corners.push(a, b, c)
    super.triangle(a, b, c, paint, tone)
  }
  override geometry() {
    const g = super.geometry()
    const { position, color, normal } = g.attributes
    const uv = new Float32Array(position.count * 2)
    const unit = new T.Vector3()
    // Reused corners share the light across a bough even where its UVs split.
    const light = new Map<Point, T.Vector3>()
    // Project the leaf texture along each face's dominant axis. Bias illumination
    // upward so the underside picks up some daylight transmitted through leaves.
    for (let i = 0; i < position.count; i += 3) {
      if (color.getY(i) < Math.max(color.getX(i), color.getZ(i)) * 1.07) continue
      unit.fromBufferAttribute(normal, i)
      const x = Math.abs(unit.x),
        y = Math.abs(unit.y),
        z = Math.abs(unit.z)
      const top = y > x && y > z
      unit.y += 0.28
      for (let j = i; j < i + 3; j++) {
        uv[2 * j] = (top || z >= x ? position.getX(j) : position.getZ(j)) * 0.32
        uv[2 * j + 1] = (top ? position.getZ(j) : position.getY(j)) * 0.32
        const corner = this.corners[j]
        const accumulated = light.get(corner)
        if (accumulated) accumulated.add(unit)
        else light.set(corner, unit.clone())
      }
    }
    for (const value of light.values()) value.normalize()
    for (let j = 0; j < position.count; j++) {
      const n = light.get(this.corners[j])
      if (n) normal.setXYZ(j, n.x, n.y, n.z)
    }
    this.corners.length = 0
    g.setAttribute("uv", new T.BufferAttribute(uv, 2))
    return g
  }
  plant(root: T.Group, name: string) {
    this.add(root, name, this.material, true)
  }
}

// Ragged, offset rings leave gaps between neighboring boughs. Darker skirts
// and a paler upper surface give each cluster its own depth in overcast light.
function crown(
  b: Batch,
  random: Random,
  center: Point,
  w: number,
  h: number,
  d: number,
  paint: number,
  sides = 5,
  offshoots = b instanceof FoliageBatch,
) {
  const [x, y, z] = center
  const a = random() * tau
  const ring = (high: boolean) =>
    Array.from({ length: sides }, (_, i): Point => {
      const t = a + ((i + (high ? 0.31 : 0) + random() * 0.24) * tau) / sides
      const r = 0.72 + random() * 0.39
      return [
        x + Math.cos(t) * w * r,
        y + (high ? 0.27 : -0.66) * h + random() * 0.39 * h,
        z + Math.sin(t) * d * r,
      ]
    })
  const lower = ring(false),
    upper = ring(true)
  const top: Point = [x + w * 0.19, y + h, z - d * 0.11],
    bottom: Point = [x - w * 0.12, y - h, z + d * 0.22]
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    b.triangle(bottom, lower[i], lower[j], paint, 0.62)
    b.triangle(lower[i], upper[i], lower[j], paint, 0.82)
    b.triangle(lower[j], upper[i], upper[j], paint, 0.93)
    b.triangle(upper[i], top, upper[j], paint, 1.09)
    // Small offshoots break the outline without a separate transparent layer.
    if (offshoots && i % 2 === 0) {
      const t = a + ((i + 0.31) * tau) / sides
      const tip: Point = [
        x + Math.cos(t) * w * 1.21,
        y + Math.sin(t * 3) * h * 0.56,
        z + Math.sin(t) * d * 1.21,
      ]
      b.triangle(lower[i], upper[i], tip, paint, 0.87)
      b.triangle(tip, upper[i], lower[j], paint, 0.88)
    }
  }
}

export function palm(b: Batch, random: Random) {
  const bend = 0.27 + random() * 0.89
  let foot: Point = [0, -0.3, 0]
  for (let i = 1; i <= 8; i++) {
    const t = i / 8,
      tip: Point = [bend * t * t, 7 * t, 0]
    b.pole(foot, tip, 0.26 - 0.084 * t, i % 2 ? 0x836348 : 0x9a7958, 0.24 - 0.085 * t, 6)
    foot = tip
  }
  b.stone(bend, 6.92, 0, 0.47, 0.69, 0.47, 0x6b5238)
  for (let i = 0; i < 13; i++) {
    const angle = i * 2.4,
      c = Math.cos(angle),
      s = Math.sin(angle)
    const tilt = (i % 3) * 0.75,
      L = 3.32 + random() * 0.98 - tilt * 0.33
    const at = (t: number, w = 0, h = 0): Point => [
      bend + c * L * t - s * w,
      7 + Math.sin(t * 2.66) * (1.1 + tilt * 0.42) + t * (tilt * 1.5 - 1.97) + h,
      s * L * t + c * w,
    ]
    const paint = leaves[(i * 3) % leaves.length]
    // Splayed leaflets hang at increasing angles toward the ends of a frond.
    for (const side of [-1, 1]) {
      for (let j = 0; j < 5; j++) {
        const t = j * 0.18,
          u = t + 0.18
        const width = 0.46 * Math.sin((t + 0.14) * 2.91) * side
        b.triangle(at(t), at(u), at(u + 0.078, width, -0.2 - 0.16 * t), paint, side < 0 ? 0.83 : 1.1)
        b.triangle(at(t), at(u + 0.078, width, -0.2 - 0.16 * t), at(t + 0.104, width * 0.85, -0.24), paint)
      }
    }
  }
}

export function cypress(b: Batch) {
  const random = b instanceof FoliageBatch ? b.variation : randomSource(241)
  b.pole([0, -0.3, 0], [0, 4.2, 0], 0.23, 0x685342, 0.14, 5)
  crown(b, random, [0, 3.62, 0], 0.96, 2.85, 0.93, 0x345b43, 7)
  for (let i = 0; i < 7; i++) {
    const t = i / 7,
      w = 0.61 - t * 0.31
    const v = i * 2.4
    crown(
      b,
      random,
      [Math.cos(v) * w * 0.72, 2.62 + 4.8 * t, Math.sin(v) * w * 0.72],
      w,
      1.5,
      w,
      i % 2 ? 0x3f6845 : 0x486f40,
      4,
    )
  }
  crown(b, random, [0.13, 7.18, -0.08], 0.36, 1.55, 0.35, 0x568049, 4)
}

export function pine(b: FoliageBatch, random: Random = b.variation) {
  const fork: Point = [0.11, 3.19, 0.12]
  b.pole([0, -0.34, 0], fork, 0.37, 0x6d513c, 0.23, 6)
  b.pole(fork, [0.39, 5.82, -0.08], 0.23, 0x69523f, 0.11, 5)
  for (let i = 0; i < 6; i++) {
    const angle = i * 2.4,
      c = Math.cos(angle),
      s = Math.sin(angle),
      r = 1.67 + random() * 0.8
    const joint: Point = [c * r * 0.52, 3.97 + 0.12 * i, s * r * 0.52]
    const end: Point = [c * r, 5.59 + 0.16 * i, s * r]
    b.pole([0.14, 3.21 + 0.18 * i, 0.11], joint, 0.145, 0x604b3a, 0.105, 4)
    b.pole(joint, end, 0.105, 0x594735, 0.054, 3)
    b.pole(joint, [end[0] - s * 0.74, end[1] - 0.38, end[2] + c * 0.74], 0.069, 0x5d4c3e, 0, 3)
    crown(b, random, end, 1.82 + random() * 0.38, 1.42 + random() * 0.44, 2.06, pines[i % 4], 5)
  }
  crown(b, random, [-0.07, 6.77, -0.23], 2.56, 1.74, 2.53, 0x748e47, 6)
}

function canopy(b: Batch, random: Random) {
  b.pole([0, -0.24, 0], [-0.29, 5.38, 0.24], 0.32, 0x5d4b3d, 0.14, 4)
  crown(b, random, [-0.73, 5, -0.56], 3.48, 3.96, 3.14, 0x526f3f, 5, false)
  crown(b, random, [1.55, 5.37, 1.08], 2.56, 3.1, 2.92, 0x637f48, 4, false)
  crown(b, random, [-0.5, 7.83, 0.24], 2.98, 3.21, 2.57, 0x708845, 5, false)
}

/** Monza's umbrella pines and deciduous canopy. Each grove culls independently. */
export function royalPark(root: T.Group, track: Circuit, ground: GroundHeight) {
  const random = randomSource(871)
  const b = new FoliageBatch()
  const shapes = randomSource(177)
  const variants = Array.from({ length: 3 }, () => {
    pine(b, shapes)
    const near = b.geometry()
    canopy(b, shapes)
    return { near, far: b.geometry() }
  })
  const centers = Array.from({ length: Math.ceil(track.length / 9) }, (_, i) => track.sample(i * 9))
  const m = new T.Matrix4()
  const tint = new T.Color()
  for (const side of [-1, 1]) {
    for (let start = 0; start < track.length; start += 247) {
      for (const near of [true, false]) {
        const shape = variants[Math.floor(random() * variants.length)]
        const grove = new T.InstancedMesh(near ? shape.near : shape.far, b.material, near ? 30 : 64)
        grove.name = "Royal park"
        grove.castShadow = grove.receiveShadow = true
        let count = 0
        for (const row of near ? [22] : [33, 52, 84, 128]) {
          for (
            let d = start + random() * 7;
            d < Math.min(start + 247, track.length);
            d += (near ? 8.6 : 16.2) + random() * 5.2
          ) {
            const p = track.sample(d, side * (row + random() * (row * 0.24)))
            if (p.x > -50 && p.x < 53 && p.z > -335 && p.z < 248) continue
            if (centers.some((t) => (t.x - p.x) ** 2 + (t.z - p.z) ** 2 < 21 ** 2)) continue
            const size = (near ? 1.15 : 1.45) + random() * 0.83 + row * 0.008
            m.makeRotationY(random() * tau).scale(new T.Vector3(size, size * (0.74 + random() * 0.61), size))
            m.setPosition(p.x, ground(p.x, p.z) - 0.3, p.z)
            grove.setMatrixAt(count, m)
            grove.setColorAt(
              count++,
              tint.setRGB(0.7 + random() * 0.41, 0.74 + random() * 0.32, 0.68 + random() * 0.42),
            )
          }
        }
        grove.count = count
        if (count) root.add(grove)
      }
    }
  }
}
