import * as T from "three"
import type { Circuit } from "../src/circuit.js"
import { roadSection } from "../src/circuit-surface.js"

type Point = [number, number, number]
const white = 0xf9f8f1,
  red = 0xf63228,
  steel = 0x607482,
  carbon = 0x172439
export function texture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext("2d")!)
  const t = new T.CanvasTexture(canvas)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 8
  t.colorSpace = T.SRGBColorSpace
  return t
}
function randomizer() {
  let seed = 183
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
function pavement() {
  const random = randomizer()
  return texture(1024, 1024, (c) => {
    const image = c.createImageData(1024, 1024)
    for (let x = 0; x < 1024; x++) {
      const u = x / 1024
      const groove = (u: number) => Math.exp(-u * u * 1500)
      const rubber =
        (groove(u - 0.46) + groove(u - 0.54) + 0.5 * groove(u - 0.24) + 0.5 * groove(u - 0.76)) * 14
      const line = random() * 4 + Math.cos(x / 43) * 2 - rubber
      for (let y = 0; y < 1024; y++) {
        const i = (y * 1024 + x) * 4
        const v = 79 + line + 30 * (random() + random() - 1) + Math.sin(y / 23 + x / 47) * 2
        image.data.set([v, v + 1, v + 4, 255], i)
      }
    }
    c.putImageData(image, 0, 0)
    for (let i = 0; i < 2600; i++) {
      const u = random() * 1024
      c.fillStyle = random() > 0.5 ? "#2a1e1710" : "#fff6e110"
      c.fillRect(u, random() * 1024, 1 + random() * 2, 4 + random() * 80)
    }
    for (let i = 0; i < 950; i++) {
      c.fillStyle = "#1b1c2250"
      c.fillRect(random() * 1024, random() * 1024, random() * 3, 1 + random() * 3)
    }
  })
}

// Flat faces are collected into a handful of static meshes, including the pit crowd.
class Batch {
  positions: number[] = []
  colors: number[] = []
  uv: number[] = []
  indices: number[] = []
  quad(a: Point, b: Point, c: Point, d: Point, tint = white, u = 0, v = 0, u2 = 1, v2 = 1) {
    const i = this.positions.length / 3,
      color = new T.Color(tint)
    this.positions.push(...a, ...b, ...c, ...d)
    for (let k = 0; k < 4; k++) this.colors.push(color.r, color.g, color.b)
    this.uv.push(u, v, u2, v, u2, v2, u, v2)
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  mesh(group: T.Group, map?: T.Texture, lit = false, cutout = false) {
    const geo = new T.BufferGeometry()
    geo.setAttribute("position", new T.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute("color", new T.Float32BufferAttribute(this.colors, 3))
    geo.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2))
    geo.setIndex(this.indices)
    const props = { vertexColors: true, side: T.DoubleSide, map: map ?? null, alphaTest: cutout ? 0.3 : 0 }
    if (lit) geo.computeVertexNormals()
    const mat = lit ? new T.MeshLambertMaterial(props) : new T.MeshBasicMaterial(props)
    const m = new T.Mesh(geo, mat)
    m.receiveShadow = lit
    group.add(m)
    return m
  }
}

export function road(track: Circuit) {
  const group = new T.Group(),
    city = track.name === "Monaco",
    random = randomizer()
  const solid = new Batch(),
    paint = new Batch(),
    decor = new Batch(),
    asphalt = new Batch(),
    fence = new Batch(),
    boards = new Batch()
  const w = track.halfWidth,
    b = track.barrier
  function point(s: number, x: number, y: number): Point {
    const p = track.sample(s, x)
    return [p.x, p.y + y, p.z]
  }
  function stripe(
    batch: Batch,
    from: number,
    to: number,
    left: number,
    right: number,
    y: number,
    tint: number,
    v = 0,
    end = 1,
  ) {
    batch.quad(
      point(from, left, y),
      point(from, right, y),
      point(to, right, y),
      point(to, left, y),
      tint,
      0,
      v,
      1,
      end,
    )
  }
  function wall(
    batch: Batch,
    from: number,
    to: number,
    x: number,
    low: number,
    high: number,
    color: number,
    u = 0,
    end = 1,
  ) {
    batch.quad(
      point(from, x, low),
      point(to, x, low),
      point(to, x, high),
      point(from, x, high),
      color,
      u,
      0,
      end,
      1,
    )
  }
  function billboard(s: number, l: number, r: number, bottom: number, top: number, kind: number) {
    boards.quad(
      point(s, l, bottom),
      point(s, r, bottom),
      point(s, r, top),
      point(s, l, top),
      0xffffff,
      0,
      1 - (kind + 1) / 8,
      1,
      1 - kind / 8,
    )
  }
  function box(
    s: number,
    x: number,
    y: number,
    width: number,
    height: number,
    depth: number,
    color: number,
    tilt = 0,
  ) {
    const { heading, x: px, y: py, z: pz, grade, bank } = track.sample(s, x)
    const dx = Math.cos(heading),
      dz = Math.sin(heading)
    const p = (i: number, j: number, k: number): Point => [
      px + (dx * i * width) / 2 - (dz * k * depth) / 2,
      py + y + (j * height) / 2 + i * (tilt + (width * Math.tan(bank)) / 2) - (k * depth * grade) / 2,
      pz + (dz * i * width) / 2 + (dx * k * depth) / 2,
    ]
    const a = p(-1, -1, -1),
      b = p(1, -1, -1),
      c = p(1, -1, 1),
      d = p(-1, -1, 1)
    const e = p(-1, 1, -1),
      f = p(1, 1, -1),
      g = p(1, 1, 1),
      h = p(-1, 1, 1)
    solid.quad(a, b, f, e, color)
    solid.quad(c, d, h, g, color)
    solid.quad(b, c, g, f, color)
    solid.quad(d, a, e, h, color)
    solid.quad(e, f, g, h, color)
    solid.quad(a, d, c, b, color)
  }
  const u = (x: number) => 0.5 + x / (2 * b + 1)
  for (let i = 0; i < track.sections; i++) {
    const { s, t, strips, tunnel } = roadSection(track, i)
    const tints = {
      Asphalt: tunnel ? 0x676b79 : 0xffffff,
      White: tunnel ? 0xaeb4be : white,
      Red: red,
      Runoff: city ? 0x2b999c : 0x0c8a61,
    }
    for (const { left, right, surface, heights } of strips) {
      const batch = surface === "Asphalt" ? asphalt : paint
      batch.quad(
        point(s, left, heights[0]),
        point(s, right, heights[1]),
        point(t, right, heights[2]),
        point(t, left, heights[3]),
        tints[surface],
        u(left),
        s / 16,
        u(right),
        t / 16,
      )
    }
    for (const sign of [-1, 1]) {
      const x = sign * b
      wall(solid, s, t, x, -0.03, 0.87, i % 3 === 1 ? 0xc7cbd0 : 0xe5e6e5)
      wall(solid, s, t, x - sign * 0.01, 0, 0.13, 0x414755)
      stripe(solid, s, t, x, x + sign * 0.36, 0.87, white)
      const start = s < 162 || s > track.length - 140
      const open = city && sign === 1 && start
      if (!open && !tunnel && !(city && s > 2460 && s < 2780)) {
        wall(fence, s, t, x + sign * 0.23, 0.86, 3.78, 0xffffff, 0, 1)
        if (i % 2 === 0) box(s, x + sign * 0.23, 2.29, 0.07, 3.02, 0.07, steel)
      }
      if (!open && i % 5 < 4 && !tunnel) {
        const banner = Math.floor(i / 20) % 3
        const u = (i % 5) / 4,
          flip = sign === 1
        boards.quad(
          point(s, x - sign * 0.03, 0.14),
          point(t, x - sign * 0.03, 0.14),
          point(t, x - sign * 0.03, 0.84),
          point(s, x - sign * 0.03, 0.84),
          0xffffff,
          flip ? 1 - u : u,
          1 - (banner + 1) / 8,
          flip ? 0.75 - u : u + 0.25,
          1 - banner / 8,
        )
      } else if (open) wall(decor, s, t, x - 0.025, 0.13, 0.6, i % 4 < 2 ? red : white)
    }
    if (tunnel) {
      stripe(solid, s, t, -b - 0.7, b + 0.7, 5.8, 0x343b47)
      wall(solid, s, t, -b, 0.86, 5.8, 0x454852)
      for (const x of [-4, 4])
        stripe(decor, s, t, x - 0.11, x + 0.11, 5.74, i % 5 === 0 ? 0x4c515a : 0xffefc7)
      if (i % 3 === 0) box(s, b + 0.08, 3.1, 0.65, 5.5, 0.8, 0x8993a2)
    }
  }
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 32; i++) {
      const size = w / 16
      stripe(
        paint,
        (j - 1) * size,
        j * size,
        (i - 16) * size,
        (i - 15) * size,
        0.025,
        (i + j) % 2 ? white : 0x171920,
      )
    }
  for (let i = 0; i < 16; i++) {
    const s = -6 - 8 * i,
      x = i % 2 ? 3 : -3
    stripe(paint, s + 2.82, s + 2.98, x - 1.38, x + 1.38, 0.02, white)
    for (const k of [-1, 1]) stripe(paint, s - 1.8, s + 2.82, x + 1.3 * k, x + 1.38 * k, 0.02, white)
    stripe(paint, s + 1.52, s + 1.64, x - 0.45, x + 0.45, 0.02, 0xffcc3c)
  }
  function gantry(s: number, lights: boolean) {
    for (const x of [-b - 0.6, b + 0.6]) box(s, x, 3.4, 0.48, 6.8, 0.82, steel)
    box(s, 0, 6.48, b * 2 + 2, 1.95, 0.85, carbon)
    billboard(s - 0.45, -b - 1, b + 1, 5.55, 7.43, 3)
    if (lights) {
      box(s, 0, 4.94, 4.05, 1.15, 0.45, 0x15191e)
      for (let j = -2; j <= 2; j++)
        for (const h of [4.7, 5.18]) box(s - 0.25, j * 0.73, h, 0.37, 0.36, 0.09, 0x521b23)
    }
  }
  gantry(10, true)
  for (const s of city ? [460, 1090, 2015, 2520] : [430, 1600, 2800, 3500, 4500]) gantry(s, false)
  for (const turn of city
    ? [220, 855, 1138, 1270, 2114, 2393, 2720, 2925]
    : [622, 1833, 2195, 2563, 3645, 4828]) {
    const sign = track.sample(turn).curvature > 0 ? -1 : 1
    for (const [j, delta] of [150, 100, 50].entries()) {
      if (city && delta > 100) continue
      const x = b * sign
      billboard(turn - delta, x - 0.95, x + 0.95, 2, 3.05, 4 + j)
    }
  }

  // The pit lane follows the curve of the street, with glazed suites above each garage.
  for (let j = 0; j < 22; j++) {
    const s = -20 + j * 6.1
    const x = -b - 11
    box(s, x, 3.2, 12, 6.4, 6.35, 0xd7dce1)
    box(s, x + 6.04, 1.61, 0.12, 3.08, 5.6, 0x253449)
    box(s, x + 6.1, 3.58, 0.3, 0.4, 6.14, j % 3 ? red : carbon)
    box(s, x + 6.08, 5.16, 0.25, 2.19, 5.78, 0x35607a)
    box(s, x + 0.65, 6.52, 14.3, 0.31, 6.43, white)
    if (j % 3 === 0) {
      box(s, x + 6.6, 8, 0.067, 3.55, 0.067, steel)
      wall(decor, s - 1.84, s, x + 6.6, 8.6, 9.7, j % 2 ? red : white)
    }
  }
  const crowd = [0xfcd252, 0xe84532, 0xe43e23, 0x164975, 0xf1e8d1, 0x2686a1, 0x173a4a]
  function stand(s: number, side: number) {
    const place = (x: number) => side * (b + x)
    for (let row = 0; row < 9; row++) {
      const mid = place(3 + row * 0.86),
        y = 1.9 + row * 0.51
      box(s, mid, y, 0.92, 0.62, 34, 0x83919c)
      for (let j = 0; j < 49; j++) {
        if (random() < 0.1) continue
        const a = s - 16 + j * 0.67
        const h = y + 0.54 + random() * 0.23
        const shirt = crowd[Math.floor(random() * crowd.length)]
        const x = mid + random() * 0.15
        wall(decor, a - 0.2, a + 0.2, x, y + 0.24, h + 0.2, shirt)
        wall(decor, a - 0.11, a + 0.11, x, h + 0.19, h + 0.43, random() > 0.5 ? 0xe6a982 : 0x895b49)
      }
    }
    for (let j = -16; j <= 16; j += 8) box(s + j, place(11), 4.8, 0.3, 9.6, 0.34, steel)
    box(s, place(6.6), 9.36, 12.6, 0.23, 35, white, -0.9 * side)
    box(s, place(0.38), 10.2, 0.2, 0.62, 35, red)
  }
  for (const s of [-45, -82, -119]) stand(s, -1)
  if (!city) for (const s of [-112, -74, -36, 2, 40, 78, 116, 154, 192, 230, 268]) stand(s, 1)
  const mesh = texture(128, 128, (c) => {
    c.strokeStyle = "#414858a0"
    c.lineWidth = 1.22
    for (let i = -128; i <= 256; i += 8)
      for (const j of [-1, 1]) {
        c.beginPath()
        c.moveTo(i, 0)
        c.lineTo(i + j * 128, 128)
        c.stroke()
      }
    c.fillStyle = "#666979"
    c.fillRect(0, 0, 128, 3)
  })
  const signs = texture(1024, 1024, (c) => {
    const labels = [
      "///  A P E X    M O T O R S P O R T",
      "V E L O C E    /    R A C I N G",
      city ? "M O N A C O     •     G P" : "M O N Z A     •     G P",
      city
        ? "///    M O N A C O    |    G R A N D   P R I X"
        : "///    M O N Z A    |    G R A N D   P R I X",
      "150",
      "100",
      "50",
    ]
    labels.forEach((label, i) => {
      c.fillStyle = ["#132236", "#e9291e", "#08796f", "#101a2e"][i] ?? "#fffcf1"
      c.fillRect(0, 128 * i, 1024, 128)
      c.fillStyle = i < 4 ? "#ffffff" : "#101421"
      c.font = "italic 900 88px sans-serif"
      c.textAlign = "center"
      c.textBaseline = "middle"
      c.save()
      c.translate(512, 128 * i + 64)
      c.scale((i < 4 ? 855 : 720) / c.measureText(label).width, 1)
      c.fillText(label, 0, 0)
      c.restore()
    })
  })
  asphalt.mesh(group, pavement(), true).name = "Asphalt"
  solid.mesh(group, undefined, true).castShadow = true
  paint.mesh(group).name = "Paint"
  decor.mesh(group)
  fence.mesh(group, mesh, false, true)
  boards.mesh(group, signs)
  return group
}
