import * as T from "three"
import type { Circuit } from "./circuit.js"
import { randomSource } from "./level.js"
import { addTerrain, type GroundHeight } from "./race-scenery-terrain.js"
import { pine, palm, cypress, royalPark, FoliageBatch } from "./race-foliage.js"
import { addMarina } from "./race-scenery-marina.js"
import { Batch, tau, type Point } from "./race-scenery-mesh.js"

type Random = () => number
const white = 0xfff8e6,
  jade = 0x466e62
const plaster = [0xf8e7c9, 0xfff9eb, 0xf6c892, 0xeba98b, 0xffe1a6, 0xead0b6, 0xe5eee8]
const glass = [0x315467, 0x486675, 0x477b89, 0x436672, 0x1f455f]

function residence(
  b: Batch,
  random: Random,
  w: number,
  d: number,
  floors: number,
  modern: boolean,
  close: boolean,
) {
  const wall = modern
    ? [0xd8dfdd, 0xfff7eb, 0xf1e4d0][Math.floor(random() * 3)]
    : plaster[Math.floor(random() * plaster.length)]
  const pane = glass[Math.floor(random() * glass.length)]
  const h = floors * 3.15 + 1,
    W = w * 0.5,
    D = d * 0.5
  b.box(0, h * 0.5 - 0.42, 0, w, h + 0.84, d, wall)
  // Glazing, dividers and floor slabs wrap around all four elevations.
  for (let j = 0; j < 4; j++) {
    const wide = j % 2 ? D : W,
      deep = j % 2 ? W : D,
      side = j < 2 ? 1 : -1
    const at = (x: number, y: number, z: number): Point =>
      j % 2 ? [side * (deep + z), y, -side * x] : [side * x, y, side * (deep + z)]
    const panel = (a: number, y: number, u: number, v: number, z: number, color: number, tone = 1) => {
      b.quad(at(a, y, z), at(a + u, y, z), at(a + u, y + v, z), at(a, y + v, z), color, tone)
    }
    const cols = Math.max(3, Math.round((wide * 2) / (modern ? 3.4 : 3.08)))
    const x0 = 0.67 - wide,
      span = -2 * x0,
      cell = span / cols
    panel(x0, 0.2, span, h - 1, 0.035, pane)
    const pillar = modern ? 0.19 : cell * 0.44
    for (let i = 0; i <= cols; i++) panel(x0 + cell * i - pillar * 0.5, 0.19, pillar, h - 0.91, 0.088, wall)
    for (let i = 0; i < floors; i++) {
      const y = i * 3.15
      panel(x0 - 0.12, y + 0.05, span + 0.24, 0.76, 0.13, wall)
      panel(x0 - 0.12, y + 2.73, span + 0.24, 0.5, 0.13, wall, 0.84)
      if (close && modern) panel(x0, y + 0.79, span, 0.55, 0.058, 0x769fac)
      if (i > 0 && (modern || (close && j === 0))) {
        const deck = modern ? wide + 0.44 : wide - 0.41
        b.quad(at(-deck, y, 0.01), at(-deck, y, 1.04), at(deck, y, 1.04), at(deck, y, 0.01), white)
        panel(-deck, y - 0.01, deck * 2, 0.25, 1.04, white)
        panel(-deck, y + 0.26, deck * 2, 0.43, 1.02, modern ? 0x7eacb9 : jade)
        if (close) panel(-deck, y + 0.7, deck * 2, 0.095, 1.04, white)
      }
    }
  }
  b.box(0, h + 0.03, 0, w + 0.75, 0.5, d + 0.75, white)
  if (modern) {
    b.box(-w * 0.12, h + 1, 0, w * 0.56, 1.71, d * 0.69, 0xc3cac4)
    b.box(-w * 0.12, h + 1.89, 0, w * 0.58, 0.24, d * 0.72, white)
    if (floors > 10) b.pole([0, h, 0], [0, h + 6.1, 0], 0.095, 0x536671, 0.053)
  } else {
    const roof = random() > 0.5 ? 0xc36644 : 0xb15037
    const a: Point = [-W - 0.25, h + 0.23, D + 0.25],
      c: Point = [W + 0.25, h + 0.23, D + 0.25]
    const e: Point = [W + 0.25, h + 0.23, -D - 0.25],
      f: Point = [-W - 0.25, h + 0.23, -D - 0.25]
    const u: Point = [-W * 0.63, h + 2.69, 0],
      v: Point = [W * 0.63, h + 2.69, 0]
    b.quad(a, c, v, u, roof)
    b.quad(e, f, u, v, roof)
    b.triangle(a, u, f, roof)
    b.triangle(c, e, v, roof)
    b.box(-w * 0.26, h + 1.7, -0.7, 1.1, 3.3, 1.1, wall)
    if (close) {
      const awning = [0xcf513f, 0x338583, 0xe89238][Math.floor(random() * 3)]
      for (let i = 0; i < 12; i++) {
        const x = ((i - 6) * w) / 12
        b.quad(
          [x, 3.42, D + 0.11],
          [x, 2.87, D + 1.72],
          [x + w / 12, 2.87, D + 1.72],
          [x + w / 12, 3.42, D + 0.11],
          i % 2 ? awning : white,
        )
      }
    }
  }
}

function campanile(b: Batch) {
  b.box(0, 9.32, 0, 5.7, 19.9, 5.7, 0xf2bf80)
  for (const h of [5.2, 15.9, 19.2, 24.2]) b.box(0, h, 0, 6.24, 0.54, 6.24, white)
  b.box(0, 21.76, 0, 4.85, 4.45, 4.85, 0x304955)
  for (const s of [-1, 1]) for (const t of [-1, 1]) b.box(s * 2.43, 21.7, t * 2.43, 1.04, 4.85, 1.04, white)
  b.pole([0, 24.45, 0], [0, 25.41, 0], 3.21, jade, 3.11, 8)
  b.pole([0, 25.38, 0], [0, 28.23, 0], 3.12, jade, 1.26, 8)
  b.pole([0, 28.23, 0], [0, 30.59, 0], 1.26, jade, 0, 8)
  b.pole([0, 28.66, 0], [0, 32.31, 0], 0.105, 0xa87d37)
  b.stone(0, 32.28, 0, 0.53, 0.53, 0.53, 0xefaf4a)
}

/** Cliffs step up behind the harbor. Every terrace shares its contour with the buildings above it. */
function headland(root: T.Group, material: T.Material, random: Random) {
  const b = new Batch()
  const yaw = 0.524,
    c = Math.cos(yaw),
    s = Math.sin(yaw)
  const at = (t: number, d: number, h: number): Point => {
    const r = d + Math.sin(t * 0.055) * 6 + Math.cos(t * 0.023) * 8
    return [335 + c * t + s * r, h, 250 - s * t + c * r]
  }
  const layers = [
    [-3, -2, 0xbebaa2],
    [4, 4, 0xb6a187],
    [23, 4, 0x658650],
    [32, 12, 0xc5aa87],
    [49, 12, 0x638c55],
    [56, 22, 0x9b9075],
    [73, 22, 0x658850],
    [88, 33, 0x9e9b76],
    [107, 33, 0x587c59],
    [133, 52, 0x758c77],
    [172, 99, 0x668684],
    [204, 128, 0x657b7f],
    [235, -4, 0x5b8378],
  ]
  let prev: Point[] = []
  for (let t = -184; t <= 325; t += 7) {
    const level = Math.min(1, (t + 185) / 53, (340 - t) / 67)
    const row = layers.map(([d, h], i) =>
      at(
        t,
        d + random() * 2,
        (h +
          (i < 9
            ? 0
            : i === 9
              ? random() * 10
              : Math.sin(t * 0.029) * 11 + Math.cos(t * 0.071) * 6 + random() * 10)) *
          level,
      ),
    )
    if (prev.length)
      for (let k = 1; k < row.length; k++) {
        b.quad(prev[k - 1], row[k - 1], row[k], prev[k], layers[k][2], 0.82 + random() * 0.3)
      }
    prev = row
    if (t % 3 === 0) {
      const [x, y, z] = at(t, -1, 0.08)
      b.stone(x, y, z, 3.8, 2.17, 4.9, 0xc2b596)
    }
  }
  b.add(root, "Cape limestone", material)
  for (const [tier, [d, h]] of [
    [14, 4],
    [41, 12],
    [65, 22],
    [97, 33],
  ].entries()) {
    for (let t = -121 + random() * 14; t < 269;) {
      const w = 10 + random() * 9
      b.pose(...at(t, d, h - 0.61), yaw + random() * 0.16 - 0.08)
      if (tier === 2 && Math.abs(t + 6) < 10) campanile(b)
      else if (random() > 0.12) {
        const modern = random() < 0.14 + tier * 0.08
        const floors = Math.floor(2 + random() * (modern ? 5 + tier * 1.82 : 3))
        residence(b, random, w, 10, floors, modern, false)
      }
      b.pose(...at(t + w / 2 + 1.35, d - 5, h), yaw, 0.87 + random() * 0.91)
      cypress(b)
      b.pose(...at(t + w * 0.31, d - 7.54, h - 0.53), yaw, 0.62)
      b.stone(1.1, 3.61, 0, 4.5, 5.52, 3.18, 0x276849)
      b.stone(-1.42, 2.36, 0, 4.1, 3.2, 3.7, 0x49945b)
      t += w + 2.6 + random() * 2.5
    }
  }
  b.add(root, "Belvedere waterfront", material)
}

function terraces(root: T.Group, material: T.Material, random: Random) {
  // A steep planted hillside rises from the town to the lower foothills.
  const b = new Batch()
  for (let x = -66; x > -387; x -= 54) {
    const h = (-66 - x) * 0.31
    for (let z = -601; z < 580; z += 29) {
      const v = 14 + random() * 6
      b.quad(
        [x, h - 0.2, z],
        [x, h - 0.2, z + 29],
        [x - 54, h + 16.55, z + 29],
        [x - 54, h + 16.55, z],
        0x608164,
        0.89 + random() * 0.27,
      )
      b.stone(x - v, h + 4, z, 14, 8, 16, random() < 0.5 ? 0x537956 : 0x79955e)
    }
  }
  b.add(root, "Hillside gardens", material)
}

function hotel(b: Batch) {
  b.pose(-83, 0, 111, Math.PI / 2)
  b.box(0, 9, 0, 54, 19.1, 18, 0xffdea9)
  for (let j = 0; j < 5; j++) {
    const h = 1 + j * 3.52
    for (let k = -7; k <= 7; k++) {
      const x = k * 3.41
      b.box(x, h + 1.38, 9.02, 1.73, 2.65, 0.19, 0x36566a)
      b.box(x, h, 9.54, 2.67, 0.41, 1.31, white)
      b.box(x, h + 0.54, 10.08, 2.57, 0.48, 0.08, 0x729d98)
    }
  }
  b.box(0, 18.91, 0, 54.7, 0.91, 18.71, white)
  b.box(0, 20.2, 0, 45, 2.71, 14.59, 0x577c78)
  for (const z of [87, 135]) {
    b.pose(-75, 0, z, 0, 1.32)
    campanile(b)
  }
}

function promenade(b: Batch, track: Circuit, random: Random) {
  // A low garden keeps the view through to the moorings from the starting grid.
  for (let i = -135; i <= 123; i += 5) {
    const p = track.sample(i, 12.6)
    b.pose(p.x, 0, p.z, -p.heading)
    b.box(0, 0.11, 0, 4.62, 0.36, 5.17, 0xe2cfaa)
    b.box(0, 0.31, 0, 4.25, 0.12, 5.17, 0x74a650)
    for (let k = 0; k < 5; k++) {
      const z = k - 2,
        y = 0.57 + random() * 0.24
      b.stone(-0.28, y, z, 1.04, 0.41, 1.32, [0x266547, 0x467835, 0x417549][k % 3])
      b.stone(0.57, y + 0.12, z, 0.91, 0.44, 1.27, 0x598936)
      const f = [0xe13271, 0xff8b7e, 0xf94b5e, 0xdb3859][Math.floor(random() * 4)]
      for (let j = 0; j < 4; j++) {
        const x = -0.46 + random() * 0.6,
          u = z + random() * 0.93 - 0.46,
          v = y + 0.28 + random() * 0.15
        b.triangle([x - 0.07, v - 0.12, u - 0.21], [x, v + 0.11, u], [x + 0.17, v - 0.06, u + 0.23], f)
        b.triangle(
          [x + 0.12, v - 0.09, u - 0.19],
          [x - 0.09, v + 0.11, u + 0.11],
          [x - 0.18, v - 0.05, u + 0.21],
          f,
        )
      }
    }
    if ((i < -22 || i > 39) && i % 20 === 0) palm(b, random)
  }
  for (const [x, z, scale] of [
    [31, -30, 0.84],
    [41, 29, 1.17],
    [38, 61, 1.18],
    [49, 86, 1.31],
    [57, 114, 0.98],
    [38, -63, 1.17],
  ]) {
    b.pose(x, 0, z, random() * tau, scale)
    palm(b, random)
  }
}

function city(root: T.Group, material: T.Material, track: Circuit, random: Random, ground: GroundHeight) {
  const centerline = Array.from({ length: Math.ceil(track.length / 5) }, (_, i) => track.sample(i * 5))
  const lots: { x: number; z: number; r: number }[] = [{ x: -83, z: 111, r: 32 }]
  const clear = (x: number, z: number, r: number) => {
    if (x + r > -48 && x - r < 104 && z + r > -138 && z - r < 199) return false
    if (x + r > 105 && z + r > -195) return false
    if (x + r > 515 && z + r > -274) return false
    if (x + r > 634 && z + r > -316) return false
    if (x + r > 725 && z + r > -426) return false
    if (x + r > 769 && z + r > -501) return false
    return (
      centerline.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 > (track.barrier + 1.1 + r) ** 2) &&
      lots.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 > (r + p.r) ** 2)
    )
  }
  const b = new Batch()
  terraces(root, material, randomSource(801))
  hotel(b)
  b.add(root, "Grand hotel", material)
  const plants = new FoliageBatch()
  promenade(plants, track, randomSource(661))
  plants.plant(root, "Promenade gardens")
  for (const side of [-1, 1]) {
    for (let i = 0; i < track.length; i += 29 + random() * 6) {
      const width = 16 + random() * 6,
        depth = 12 + random() * 5,
        r = Math.hypot(width, depth) * 0.5 + 1.1
      const p = track.sample(i, side * (track.barrier + r + 3 + random() * 6))
      if (!clear(p.x, p.z, r)) continue
      const modern = random() > 0.51
      const h = modern ? Math.floor(5 + random() * 9) : Math.floor(3 + random() * 5)
      // A street can be several storeys above its neighbour. Extend the
      // downhill facade to the lowest corner of its lot on the hillside.
      const street = Math.max(track.sample(i).y - 0.5, ground(p.x, p.z)) - 0.1
      const yaw = -p.heading - (side * Math.PI) / 2
      const c = Math.cos(yaw),
        s = Math.sin(yaw)
      let bottom = street
      for (const x of [-width / 2, width / 2]) {
        for (const z of [-depth / 2, depth / 2])
          bottom = Math.min(bottom, ground(p.x + c * x + s * z, p.z - s * x + c * z))
      }
      const lower = Math.floor((street - bottom + 0.84) / 3.15)
      const base = street - lower * 3.15
      b.pose(p.x, base, p.z, yaw)
      if (base > 0) b.box(0, -base / 2, 0, width + 0.5, base + 0.48, depth + 0.5, 0xad9f8b)
      residence(b, random, width, depth, h + lower, modern, true)
      lots.push({ x: p.x, z: p.z, r })
      if (lots.length % 8 === 0) b.add(root, "Boulevard", material, true)
    }
    b.add(root, "Arcades", material, true)
  }
  for (let z = -762; z <= 412; z += 54) {
    for (let x = -306; x <= 848; x += 53) {
      const u = x + random() * 8,
        v = z + random() * 8
      if (!clear(u, v, 18) || random() < 0.34) continue
      lots.push({ x: u, z: v, r: 18 })
      const high = random() < 0.6
      const height = Math.floor(high ? 6 + random() * 13 : 3 + random() * 4)
      const base = Math.max(ground(u, v), 0, (-66 - u) * 0.31)
      b.pose(u, base, v, 0.16 * Math.sin(z * 0.03))
      if (base > 0) b.box(0, -base / 2, 0, 26, base + 0.8, 21, 0xc6b596)
      residence(b, random, 18 + random() * 6, 18, height, high, false)
      if (lots.length % 12 === 0) b.add(root, "City blocks", material)
    }
    b.add(root, "Skyline", material)
  }
  for (const side of [-1, 1]) {
    let trees = 0
    for (let i = 3; i < track.length; i += 11 + random() * 10) {
      const p = track.sample(i, side * (track.barrier + 3.8 + random() * 2.2))
      if (!clear(p.x, p.z, 1.68)) continue
      const scale = 0.78 + random() * 0.53
      const base = ground(p.x, p.z)
      plants.pose(p.x, base, p.z, random() * tau, scale)
      if (base > 0) plants.box(0, -base / (2 * scale), 0, 2.25, base / scale + 0.2, 2.25, 0xb5ac97)
      // A low planter near the upper arm of the hairpin needs a narrow crown.
      const close = centerline.some(
        (t) => t.y > base + 1 && (p.x - t.x) ** 2 + (p.z - t.z) ** 2 < (track.barrier + 7) ** 2,
      )
      const variant = random()
      if (close) cypress(plants)
      else if (variant < 0.43) palm(plants, random)
      else if (variant < 0.71) cypress(plants)
      else pine(plants)
      plants.box(0, 0.25, 0, 2.26, 0.66, 2.26, 0xb5ac97)
      plants.box(0, 0.63, 0, 2.34, 0.15, 2.34, white)
      plants.stone(0.38, 0.76, 0.21, 1.13, 0.81, 1.03, 0x459052)
      if (++trees % 23 === 0) plants.plant(root, "Avenue")
    }
    plants.plant(root, "Old town")
  }
  for (const z of [-144, -121, -102, -81, -52, -32, -9, 13, 37, 82, 105, 132, 153, 175]) {
    plants.pose(107.71, 0, z, random() * tau, 1.08 + random() * 0.46)
    palm(plants, random)
  }
  plants.plant(root, "Promenade")
}

function horizon(root: T.Group, material: T.Material, random: Random) {
  const b = new Batch()
  for (let t = -9; t < 24; t++) {
    const a = (t * tau) / 46
    const x = 319 - 799 * Math.cos(a),
      z = -231 - 805 * Math.sin(a)
    if (x > 1000 || (x > 32 && z > -394)) continue
    b.pose(x, -14, z, -a)
    b.stone(0, 0, 0, 219, 102 + random() * 164, 194, 0x72878b)
    b.stone(-61, -9, 0, 144, 65 + random() * 71, 122, 0x617c6f)
  }
  b.add(root, "Maritime Alps", material)
}

// From Port Hercule to the outside of the tunnel, looking up the coast.
const coast = [
  [110, 180],
  [110, -159],
  [378, -159],
  [533, -198],
  [625, -253],
  [680, -288],
  [738, -341],
  [780, -395],
  [812, -483],
  [840, -534],
  [885, -666],
  [1040, -814],
  [1150, -1450],
  [-1100, -1450],
  [-1100, 1200],
  [376, 1200],
  [315, 562],
  [220, 342],
  [173, 311],
  [154, 227],
]
// Taper the hillside down to the quay before it reaches the sea.
function shore(x: number, z: number) {
  if (x < 110) return Math.max(0, -159 - z)
  for (let i = 2; i < coast.length; i++) {
    const [x1, z1] = coast[i - 1],
      [x2, z2] = coast[i]
    if (x <= x2) return z1 + ((z2 - z1) * (x - x1)) / (x2 - x1) - z - 12
  }
  return 0
}

export function createScenery(track: Circuit) {
  const root = new T.Group()
  const urban = track.layout === "monaco"
  root.name = urban ? "Riviera" : "Parco di Monza"
  const material = new T.MeshLambertMaterial({ color: 0xdde2e5, vertexColors: true, side: T.DoubleSide })
  const ground = new T.Mesh(
    urban
      ? new T.ShapeGeometry(new T.Shape(coast.map(([x, z]) => new T.Vector2(x, -z))))
      : new T.PlaneGeometry(4200, 4500),
    new T.MeshLambertMaterial({ color: urban ? 0x9f9f97 : 0x649144 }),
  )
  ground.name = urban ? "Esplanade" : "Meadows"
  ground.rotation.x = -Math.PI / 2
  ground.position.set(urban ? 0 : 539, -0.055, urban ? 0 : -370)
  // The sky, sea and ground form an ordered backdrop. At cockpit height,
  // kilometer-wide triangles can otherwise win the depth test over the road.
  ground.renderOrder = -98
  ground.material.depthWrite = false
  ground.receiveShadow = true
  root.add(ground)
  const height = addTerrain(root, track, urban ? shore : () => Infinity)
  if (!urban) {
    royalPark(root, track, height)
    return { root, update: (_seconds: number) => {} }
  }
  const update = addMarina(root, material, randomSource(382))
  headland(root, material, randomSource(694))
  city(root, material, track, randomSource(212), height)
  horizon(root, material, randomSource(356))
  return { root, update }
}
