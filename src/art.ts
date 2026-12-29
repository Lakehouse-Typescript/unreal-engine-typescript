import * as T from "three"

export type PropKind =
  | "cottage"
  | "tower"
  | "pine"
  | "tree"
  | "fountain"
  | "rock"
  | "flowers"
  | "lantern"
  | "fence"
  | "stall"
  | "door"
  | "bush"

type Point = [number, number, number]
type Paint = number
const TAU = Math.PI * 2
const wood = 0x72412c,
  oak = 0x915630,
  dark = 0x4a2b26,
  brass = 0xe8a544,
  iron = 0x313e49
const plaster = 0xffe8bb,
  glass = 0x41707a,
  stone = 0xa69a88
const cube = new T.BoxGeometry()
const blob = new T.IcosahedronGeometry(1, 0)
const sphere = new T.DodecahedronGeometry(1, 0)
const paints = new Map<Paint, T.Color>()

// Flatten the small parts into a single, flat-shaded draw call per prop.
class Model {
  readonly points: number[] = []
  readonly colors: number[] = []
  private state: number
  private transform = new T.Matrix4()
  constructor(seed: number) {
    this.state = 0x31e08831 ^ Math.imul(seed, 1433)
  }
  random() {
    this.state = (Math.imul(1664525, this.state) + 1013904223) >>> 0
    return this.state / 4294967296
  }
  pick(values: Paint[]) {
    return values[Math.floor(this.random() * values.length)]
  }
  private paint(color: Paint) {
    let c = paints.get(color)
    if (!c) {
      c = new T.Color(color)
      paints.set(color, c)
    }
    return c
  }
  // Work in a wall's local frame, including the windows, shutters and flower boxes.
  at(origin: Point, rotation: Point, draw: () => void) {
    const previous = this.transform
    const frame = new T.Matrix4().makeRotationFromEuler(new T.Euler(...rotation, "YXZ"))
    frame.setPosition(...origin)
    this.transform = previous.clone().multiply(frame)
    draw()
    this.transform = previous
  }
  tri(a: Point, b: Point, c: Point, color: Paint, tone = 1) {
    const rgb = this.paint(color)
    const v = new T.Vector3()
    for (const p of [a, b, c]) {
      v.set(...p).applyMatrix4(this.transform)
      this.points.push(v.x, v.y, v.z)
      this.colors.push(rgb.r * tone, rgb.g * tone, rgb.b * tone)
    }
  }
  quad(a: Point, b: Point, c: Point, d: Point, color: Paint, tone = 1) {
    this.tri(a, b, c, color, tone)
    this.tri(a, c, d, color, tone)
  }
  private piece(shape: T.BufferGeometry, p: Point, size: Point, q: T.Quaternion, color: Paint, tone: number) {
    const m = new T.Matrix4()
      .compose(new T.Vector3(...p), q, new T.Vector3(...size))
      .premultiply(this.transform)
    const xyz = shape.getAttribute("position"),
      index = shape.index
    const v = new T.Vector3(),
      rgb = this.paint(color)
    for (let i = 0; i < (index?.count ?? xyz.count); i++) {
      v.fromBufferAttribute(xyz, index ? index.getX(i) : i).applyMatrix4(m)
      this.points.push(v.x, v.y, v.z)
      this.colors.push(rgb.r * tone, rgb.g * tone, rgb.b * tone)
    }
  }
  box(p: Point, size: Point, color: Paint, tilt = 0, tone = 1) {
    this.piece(cube, p, size, new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), tilt), color, tone)
  }
  stone(p: Point, size: Point, color: Paint, detailed = false) {
    const q = new T.Quaternion().setFromEuler(
      new T.Euler(this.random() * 0.48, this.random() * TAU, this.random() * 0.35),
    )
    this.piece(detailed ? sphere : blob, p, size, q, color, 1)
  }
  beam(a: Point, b: Point, thickness: number, color: Paint, depth = thickness) {
    const direction = new T.Vector3(...b).sub(new T.Vector3(...a))
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), direction.clone().normalize())
    this.piece(
      cube,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      [thickness, direction.length(), depth],
      q,
      color,
      1,
    )
  }
  round(p: Point, y: number, bottom: number, top: number, color: Paint, count = 8, offset = 0) {
    const [x, h, z] = p
    const low = h - y / 2,
      high = h + y / 2
    for (let i = 0; i < count; i++) {
      const a = (TAU * i) / count + offset,
        b = (TAU * (i + 1)) / count + offset
      const base: Point = [x + bottom * Math.sin(a), low, z + bottom * Math.cos(a)]
      const next: Point = [x + bottom * Math.sin(b), low, z + bottom * Math.cos(b)]
      const upper: Point = [x + top * Math.sin(a), high, z + top * Math.cos(a)]
      const upperNext: Point = [x + top * Math.sin(b), high, z + top * Math.cos(b)]
      if (bottom) {
        this.tri(base, next, upper, color)
        this.tri(base, [x, low, z], next, color)
      }
      if (top) {
        this.tri(upper, next, upperNext, color)
        this.tri(upper, upperNext, [x, high, z], color)
      }
    }
  }
  geometry() {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute("position", new T.Float32BufferAttribute(this.points, 3))
    geometry.setAttribute("color", new T.Float32BufferAttribute(this.colors, 3))
    geometry.computeVertexNormals()
    return geometry
  }
}

function petals(m: Model, x: number, y: number, z: number, color: Paint, scale: number) {
  m.stone([x, y, z], [scale, scale * 0.86, scale], color)
  m.stone([x, y + scale * 0.64, z + scale * 0.42], [scale * 0.54, scale * 0.4, scale * 0.48], 0xffbb37)
}

function windowBox(m: Model, shutter: Paint, planter: boolean) {
  m.box([0, 0, 0.055], [1.07, 1.34, 0.11], dark)
  m.box([0, 0, 0.113], [0.86, 1.12, 0.04], glass)
  m.box([0, -0.27, 0.143], [0.84, 0.53, 0.03], 0x80b0ac)
  m.box([0, 0, 0.175], [0.067, 1.2, 0.09], plaster)
  m.box([0, 0, 0.176], [0.89, 0.078, 0.08], plaster)
  m.box([0, 0.69, 0.09], [1.28, 0.115, 0.2], oak)
  m.box([0, -0.68, 0.11], [1.32, 0.123, 0.31], oak)
  for (const s of [-1, 1]) {
    m.box([s * 0.724, 0, 0.07], [0.32, 1.26, 0.1], shutter)
    for (const y of [-0.42, 0.42]) m.box([s * 0.724, y, 0.13], [0.335, 0.11, 0.06], shutter, 0, 0.67)
    m.box([s * 0.723, 0, 0.123], [0.013, 1.21, 0.012], shutter, 0, 0.65)
  }
  if (!planter) return
  m.box([0, -0.75, 0.25], [1.22, 0.26, 0.39], wood)
  m.box([0, -0.63, 0.28], [1.29, 0.074, 0.4], 0xac663f)
  for (let i = 0; i < 7; i++) {
    const x = i * 0.182 - 0.55
    m.stone([x, -0.57, 0.31], [0.18, 0.14, 0.2], m.pick([0x396739, 0x598435, 0x6a9f50]))
    petals(m, x, -0.5 + m.random() * 0.11, 0.37, m.pick([0xc3294a, 0xff6463, 0xfff4d9, 0xe03932]), 0.09)
  }
}

function door(m: Model, variant: number) {
  const color = [0x3c7970, 0x98522f, 0xb45634, 0x44697a][variant % 4]
  m.box([0, 1.17, 0], [1.48, 2.34, 0.1], dark)
  for (let i = 0; i < 7; i++)
    m.box([(i - 3) * 0.204, 1.17, 0], [0.192, 2.29, 0.133], color, 0, 0.88 + m.random() * 0.15)
  for (const s of [-1, 1]) {
    for (const h of [0.32, 1.94]) {
      m.box([-0.37, h, s * 0.077], [0.74, 0.092, 0.035], iron)
      m.box([0, h, s * 0.081], [0.13, 0.13, 0.034], iron, Math.PI / 4)
    }
    m.box([0.48, 1.02, s * 0.08], [0.17, 0.26, 0.05], iron)
    m.stone([0.48, 1.04, s * 0.154], [0.095, 0.095, 0.095], brass, true)
    m.box([0, 1.48, s * 0.08], [0.46, 0.46, 0.034], dark, Math.PI / 4)
    m.box([0, 1.48, s * 0.109], [0.32, 0.32, 0.035], 0xffcf77, Math.PI / 4)
  }
}

function interior(m: Model, trim: Paint, textile: Paint) {
  // Keep the room walkable. Trim and furnishings hug the four walls.
  m.box([0, 3.33, 0], [5.7, 0.12, 4.7], 0x9d6844)
  for (const t of [-2.21, -1.1, 0, 1.1, 2.21]) m.box([0, 3.203, t], [5.7, 0.181, 0.172], trim)
  for (const s of [-1, 1]) {
    m.box([s * 2.8, 0.291, 0], [0.109, 0.469, 4.652], oak)
    m.box([s * 2.8, 0.56, 0], [0.143, 0.089, 4.652], trim)
    m.box([s * 1.82, 0.291, 2.314], [2.12, 0.47, 0.126], oak)
    m.box([s * 1.82, 0.56, 2.314], [2.12, 0.09, 0.154], trim)
    m.box([s * 0.81, 1.229, 2.29], [0.134, 2.406, 0.177], trim)
    for (const t of [-2.23, 0, 2.23]) m.box([s * 2.758, 1.69, t], [0.171, 3.22, 0.199], trim)
  }
  m.box([0, 2.41, 2.3], [1.884, 0.133, 0.19], trim)
  m.box([0, 0.291, -2.31], [5.663, 0.466, 0.113], oak)
  m.box([0, 0.56, -2.31], [5.663, 0.085, 0.15], trim)
  // Windows and folded curtains, aligned with the exterior frames.
  for (const side of [1, 2, 3]) {
    const back = side === 2
    m.at([0, 0, 0], [0, (side * Math.PI) / 2, 0], () => {
      for (const s of [-1, 1]) {
        m.at([s * (back ? 1.865 : 1.25), 1.72, back ? 2.32 : 2.82], [0, Math.PI, 0], () => {
          m.box([0, 0, 0.036], [1.214, 1.37, 0.09], trim)
          m.box([0, 0, 0.09], [1.009, 1.164, 0.045], 0xbbe5f0)
          m.box([0, -0.276, 0.113], [1.026, 0.543, 0.017], 0xffe5a1)
          m.box([0, 0, 0.134], [1.119, 0.062, 0.055], oak)
          m.box([0, 0, 0.137], [0.062, 1.284, 0.058], oak)
          m.box([0, -0.66, 0.092], [1.456, 0.123, 0.213], oak)
          m.box([0, 0.721, 0.153], [1.567, 0.063, 0.075], trim)
          for (const sign of [-1, 1]) {
            m.box([sign * 0.56, 0.201, 0.147], [0.26, 1.067, 0.074], textile, sign * 0.144)
            m.box([sign * 0.617, -0.463, 0.169], [0.168, 0.387, 0.077], textile, -sign * 0.128)
            m.box([sign * 0.621, -0.29, 0.192], [0.287, 0.072, 0.053], brass)
          }
        })
      }
    })
  }
  m.box([0, 0.062, 0], [3.26, 0.017, 2.42], textile)
  m.box([0, 0.071, 0], [3.006, 0.012, 2.165], 0xf4d2a3)
  m.box([0, 0.078, 0], [2.865, 0.011, 2.022], textile, 0, 0.68)
  m.at([0, 0, 0], [Math.PI / 2, 0, 0], () => {
    for (const x of [-0.88, 0, 0.88]) {
      m.box([x, 0, -0.085], [0.566, 0.566, 0.012], 0xe9b562, Math.PI / 4)
      m.box([x, 0, -0.093], [0.336, 0.336, 0.009], textile, Math.PI / 4)
    }
  })
}

function cottage(m: Model, variant: number) {
  const v = variant % 4
  const color = [0xffdfa3, 0xffedc9, 0xf6d9ab, 0xffe7bd][v]
  const shutter = [0x317469, 0x487079, 0xaf4b34, 0x597841][v]
  const roof = [0xb84126, 0xc9562c, 0x326475, 0xa73b2d][v]
  const ridge = [0xe36b3d, 0xe57b41, 0x518793, 0xd95c37][v]
  const timber = v === 2 ? 0x57312a : wood
  interior(m, timber, shutter)
  m.box([0, 0.023, 0], [5.86, 0.046, 4.78], 0xa3653e)
  for (let i = 0; i < 13; i++)
    m.box([0, 0.049, (i - 6) * 0.36], [5.78, 0.014, 0.345], oak, 0, 0.86 + m.random() * 0.27)
  for (let side = 0; side < 4; side++) {
    const front = side === 0,
      gable = side % 2 === 0
    const half = gable ? 3 : 2.5,
      depth = gable ? 2.5 : 3
    m.at([0, 0, 0], [0, (side * Math.PI) / 2, 0], () =>
      m.at([0, 0, depth], [0, 0, 0], () => {
        if (front) {
          for (const s of [-1, 1]) m.box([s * 1.875, 1.675, -0.09], [2.25, 3.35, 0.18], color)
          m.box([0, 2.85, -0.09], [1.5, 1, 0.18], color)
        } else {
          m.box([0, 1.675, -0.09], [half * 2 - (gable ? 0 : 0.36), 3.35, 0.18], color)
        }
        const blocks = gable ? 9 : 8
        const width = (half * 2 - 0.12) / blocks
        for (let i = 0; i < blocks; i++) {
          const x = -half + 0.06 + (i + 0.5) * width
          if (front && Math.abs(x) < 0.86) continue
          m.box(
            [x, 0.222, 0.009],
            [width - 0.01, 0.444, 0.185],
            m.pick([0x998c7c, 0xb39f85, 0xb8a994, 0x9c9487]),
          )
        }
        m.box([0, 3.22, 0.019], [half * 2 + 0.1, 0.18, 0.21], timber)
        for (const s of [-1, 1]) {
          m.box([s * (half - 0.05), 1.66, 0.006], [0.204, 3.32, 0.199], timber)
          m.beam([s * (half - 0.04), 2.28, 0.062], [s * (half - 0.93), 3.19, 0.062], 0.139, timber, 0.123)
          const x = gable ? 1.865 : 1.25
          m.at([s * x, 1.72, 0], [0, 0, 0], () => windowBox(m, shutter, front || side === 1))
        }
        if (front) {
          for (const s of [-1, 1]) {
            m.box([s * 0.812, 1.185, 0.018], [0.142, 2.37, 0.26], dark)
            m.box([s * 0.814, 0.2, 0.015], [0.21, 0.4, 0.295], stone)
          }
          m.box([0, 2.425, 0.04], [1.98, 0.16, 0.29], dark)
          m.box([0, 2.795, 0.08], [0.92, 0.34, 0.091], 0x9f5e30)
          m.box([0, 2.79, 0.15], [0.2, 0.2, 0.075], brass, Math.PI / 4)
          for (const s of [-1, 1]) m.box([s * 0.28, 2.79, 0.15], [0.085, 0.085, 0.048], plaster, Math.PI / 4)
          m.box([0, 0.051, 0.235], [1.86, 0.102, 0.62], 0xc5b29b)
        } else {
          m.box([0, 1.68, 0.02], [0.16, 3.33, 0.15], timber)
          m.box([0, 0.48, 0.05], [half * 2 - 0.15, 0.13, 0.158], timber)
        }
        if (gable) {
          m.tri([-3, 3.35, 0], [3, 3.35, 0], [0, 5.53, 0], color)
          m.tri([-3, 3.35, -0.05], [0, 5.53, -0.05], [3, 3.35, -0.05], color)
          for (const s of [-1, 1]) {
            m.beam([s * 3.01, 3.28, 0.04], [0, 5.52, 0.04], 0.174, timber)
            m.beam([s * 1.92, 3.27, 0.038], [s * 0.62, 4.52, 0.038], 0.142, timber)
            m.box([s * 0.553, 3.98, 0.001], [0.139, 1.44, 0.177], timber)
          }
          m.box([0, 4.91, 0.044], [0.144, 1.08, 0.149], timber)
          m.box([0, 3.91, 0.053], [0.938, 1.043, 0.12], dark)
          m.box([0, 3.91, 0.125], [0.742, 0.844, 0.05], 0xffb64d)
          m.box([0, 3.91, 0.18], [0.062, 0.95, 0.061], timber)
          m.box([0, 3.91, 0.174], [0.913, 0.068, 0.06], timber)
          m.box([0, 3.422, 0.141], [1.28, 0.092, 0.296], oak)
        } else {
          for (let j = -3; j <= 3; j++) m.beam([j * 0.7, 2.66, 0], [j * 0.7, 3.04, 0.37], 0.125, timber)
        }
      }),
    )
  }

  // The roof's overlapping courses follow the pitch, with a staggered tile seam.
  const angle = Math.atan2(2.49, 3.46),
    length = Math.hypot(3.46, 2.49)
  for (const s of [-1, 1]) {
    m.at([0, 5.48, 0], [0, s === 1 ? 0 : Math.PI, -angle], () => {
      m.box([length / 2, 0, 0], [length, 0.174, 5.91], dark)
      const step = length / 8
      for (let row = 0; row < 8; row++) {
        const count = row % 2 ? 10 : 11
        const w = 6.02 / count
        for (let j = 0; j < count; j++) {
          const z = w * (j - (count - 1) / 2)
          m.box(
            [(row + 0.5) * step, 0.131, z],
            [step + 0.022, 0.105, w - 0.004],
            roof,
            0.067,
            0.88 + m.random() * 0.265,
          )
        }
      }
      for (const end of [-1, 1]) m.box([length / 2, 0.03, end * 3.014], [length + 0.16, 0.249, 0.135], ridge)
      m.box([length, 0.042, 0], [0.143, 0.246, 6.08], timber)
    })
  }
  m.at([0, 5.673, 0], [Math.PI / 2, 0, 0], () => m.round([0, 0, 0], 6.21, 0.155, 0.155, ridge, 8))
  const cx = variant % 2 ? -1.83 : 1.83
  m.box([cx, 4.74, -1.55], [0.7, 1.76, 0.76], 0xca9772)
  for (let i = 0; i < 5; i++) {
    m.box([cx + (i % 2 ? -0.157 : 0.158), 4.44 + i * 0.23, -1.163], [0.318, 0.138, 0.045], 0xa66349)
    m.box([cx + 0.356, 4.54 + i * 0.21, -1.55 + (i % 2 ? -0.18 : 0.18)], [0.037, 0.117, 0.27], 0xe2b589)
  }
  m.box([cx, 5.665, -1.55], [0.91, 0.2, 0.93], 0x82412e)
  m.box([cx, 5.769, -1.55], [0.53, 0.015, 0.55], dark)
}

function tower(m: Model) {
  const slate = 0x34566a,
    patina = 0x457783,
    cream = 0xffe4ac
  m.box([0, 3.36, 0], [3.82, 6.72, 3.82], plaster)
  m.box([0, 0.245, 0], [4.2, 0.49, 4.2], 0x978b7b)
  m.box([0, 0.53, 0], [4.11, 0.14, 4.11], 0xbfac8e)
  m.box([0, 3.53, 0], [4.07, 0.2, 4.07], oak)
  m.box([0, 3.71, 0], [4.17, 0.16, 4.17], wood)
  m.box([0, 6.63, 0], [4.22, 0.28, 4.22], wood)
  for (let i = 0; i < 4; i++) {
    m.at([0, 0, 0], [0, (i * Math.PI) / 2, 0], () => {
      m.box([1.81, 3.48, 1.81], [0.352, 6.18, 0.352], 0xbc9976)
      for (let j = 0; j < 12; j++) {
        const long = j % 2 === 0
        m.box(
          [1.79, j * 0.49 + 0.77, 1.79],
          [long ? 0.59 : 0.48, 0.47, long ? 0.48 : 0.59],
          m.pick([0xd6b99a, 0xd0b28e, 0xc9a37c]),
        )
      }
      m.box([0, 1.32, 1.943], [1.48, 1.98, 0.127], dark)
      m.at([0, 2.31, 1.955], [Math.PI / 2, 0, 0], () => m.round([0, 0, 0], 0.119, 0.739, 0.739, dark, 16))
      for (let j = -2; j <= 2; j++) {
        const h = 2.11 - Math.abs(j) * 0.094
        m.box([j * 0.25, 0.59 + h / 2, 2.027], [0.21, h, 0.055], 0x69412c)
      }
      for (let j = -4; j <= 4; j++) {
        const a = (j * Math.PI) / 9
        m.box(
          [-Math.sin(a) * 0.872, 2.31 + Math.cos(a) * 0.872, 1.991],
          [0.28, 0.33, 0.196],
          j === 0 ? 0xe5bc83 : 0xc6aa8b,
          a,
        )
      }
      for (const s of [-1, 1]) {
        m.box([s * 0.866, 1.44, 1.991], [0.28, 1.76, 0.19], 0xc6aa8b)
        m.box([s * 0.871, 2.269, 2.005], [0.425, 0.137, 0.254], cream)
        m.box([s * 0.13, 1.51, 2.083], [0.122, 0.162, 0.081], brass)
        m.box([s * 1.426, 5.1, 1.92], [0.141, 2.71, 0.16], wood)
      }
      m.at([0, 5.128, 1.915], [Math.PI / 2, 0, 0], () => {
        m.round([0, 0.068, 0], 0.168, 1.182, 1.21, dark, 24)
        m.round([0, 0.156, 0], 0.073, 1.111, 1.094, brass, 24)
        m.round([0, 0.195, 0], 0.034, 1.005, 1.011, cream, 24)
      })
      for (let j = 0; j < 12; j++) {
        const a = (j * TAU) / 12
        m.box(
          [-0.866 * Math.sin(a), 5.128 + 0.866 * Math.cos(a), 2.151],
          [j % 3 ? 0.052 : 0.107, j % 3 ? 0.14 : 0.201, 0.056],
          dark,
          a,
        )
      }
      m.beam([0, 5.13, 2.174], [-0.44, 5.419, 2.174], 0.13, iron, 0.071)
      m.beam([0, 5.13, 2.184], [0.468, 5.708, 2.184], 0.081, iron, 0.078)
      m.stone([0, 5.13, 2.245], [0.111, 0.111, 0.099], brass)
      for (let j = -2; j <= 2; j++) m.beam([j * 0.81, 6.22, 1.92], [j * 0.81, 6.65, 2.27], 0.14, oak)
      m.box([1.085, 7.896, 1.085], [0.204, 1.53, 0.204], dark)
      for (const s of [-1, 1]) m.beam([s * 1.089, 7.821, 1.088], [s * 0.385, 8.49, 1.088], 0.128, oak)
    })
  }
  const hip = (y: number, h: number, w: number, u: number, c: number) =>
    m.round([0, y, 0], h, w * Math.SQRT2, u * Math.SQRT2, c, 4, Math.PI / 4)
  hip(6.86, 0.22, 2.53, 2.52, slate)
  hip(7.106, 0.46, 2.521, 1.221, patina)
  hip(7.357, 0.089, 1.285, 1.285, brass)
  m.round([0, 8.126, 0], 0.758, 0.57, 0.32, 0xbe7130, 12)
  m.round([0, 7.83, 0], 0.243, 0.697, 0.49, brass, 12)
  m.stone([0, 7.667, 0], [0.14, 0.16, 0.14], dark)
  hip(8.51, 0.175, 1.443, 1.443, wood)
  hip(8.665, 0.167, 1.655, 1.57, slate)
  hip(8.918, 0.357, 1.574, 1.153, patina)
  hip(10.113, 2.062, 1.165, 0.096, slate)
  hip(9.272, 0.132, 1.167, 1.092, patina)
  m.round([0, 11.36, 0], 0.793, 0.057, 0.04, brass, 6)
  m.stone([0, 11.16, 0], [0.17, 0.199, 0.17], brass, true)
  m.quad([0, 11.73, 0], [0, 11.375, 0], [0.549, 11.287, 0.084], [0.549, 11.65, 0.084], 0xc73321)
  m.quad([0.549, 11.65, 0.084], [0.549, 11.287, 0.084], [0, 11.375, 0], [0, 11.73, 0], 0xb4271a)
  m.tri([0.549, 11.65, 0.084], [0.549, 11.287, 0.084], [1.206, 11.534, 0], 0xe64c2f)
  m.tri([1.206, 11.534, 0], [0.549, 11.287, 0.084], [0.549, 11.65, 0.084], 0xd73520)
}

function fountain(m: Model) {
  const edge = 0xe5d2b1,
    basin = 0xb2a794,
    relief = 0xbca68e,
    water = 0x42c9db,
    mist = 0xabedf1
  const ring = (y: number, h: number, r1: number, r2: number, c: number, s = 16) =>
    m.round([0, y, 0], h, r1, r2, c, s)
  ring(0.1, 0.2, 2.105, 2.066, basin)
  ring(0.233, 0.106, 2.027, 1.965, edge)
  ring(0.422, 0.325, 1.934, 1.934, relief)
  ring(0.596, 0.083, 1.921, 1.921, water, 32)
  // Each rim is a ring of individually cut wedge stones, open to the water underneath.
  function rim(radius: number, y: number, width: number, h: number, count: number) {
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count
      const halfAngle = Math.PI / count - 0.005
      const inside = radius - width
      const point = (theta: number, r: number, level: number): Point => [
        Math.sin(theta) * r,
        level,
        Math.cos(theta) * r,
      ]
      const a0 = point(a - halfAngle, radius, y),
        a1 = point(a + halfAngle, radius, y)
      const b0 = point(a - halfAngle, inside, y),
        b1 = point(a + halfAngle, inside, y)
      const c0 = point(a - halfAngle, radius, y + h),
        c1 = point(a + halfAngle, radius, y + h)
      const d0 = point(a - halfAngle, inside, y + h),
        d1 = point(a + halfAngle, inside, y + h)
      const c = m.pick([0xe8d9bc, 0xcabfae, 0xe1d1b7, 0xd9c5ac])
      m.quad(a0, a1, c1, c0, c)
      m.quad(b1, b0, d0, d1, c, 0.75)
      m.quad(c0, c1, d1, d0, c)
      m.quad(a0, c0, d0, b0, c, 0.62)
      m.quad(a1, b1, d1, c1, c, 0.62)
      m.quad(a0, b0, b1, a1, c, 0.84)
    }
  }
  rim(2.019, 0.521, 0.347, 0.255, 24)
  ring(0.75, 0.241, 0.668, 0.602, edge, 12)
  ring(1.144, 0.567, 0.45, 0.32, basin, 10)
  ring(1.404, 0.114, 0.468, 0.487, edge, 10)
  ring(1.611, 0.339, 0.468, 0.942, relief, 12)
  ring(1.791, 0.053, 0.881, 0.881, water, 24)
  rim(0.961, 1.724, 0.134, 0.134, 16)
  ring(2.066, 0.51, 0.296, 0.145, edge, 10)
  ring(2.337, 0.108, 0.283, 0.281, relief, 10)
  ring(2.503, 0.271, 0.204, 0.351, brass, 8)
  ring(2.744, 0.241, 0.351, 0.067, 0xffc348, 8)
  for (let i = 0; i < 8; i++)
    m.at([0, 0, 0], [0, (TAU * i) / 8, 0], () => {
      const flow = (t: number): Point => [0, 1.85 + 0.77 * t - 2.002 * t * t, 0.821 + 0.774 * t]
      for (let j = 0; j < 7; j++) m.beam(flow(j / 7), flow((j + 1) / 7), 0.063, j % 3 === 1 ? 0x83e7ef : mist)
      for (let j = 0; j < 4; j++)
        m.stone(
          [m.random() * 0.25 - 0.125, 0.652 + m.random() * 0.063, 1.5 + m.random() * 0.12],
          [0.102, 0.067, 0.087],
          mist,
        )
    })
}

function pine(m: Model, variant: number) {
  const greens = [
    [0x1a5949, 0x207057, 0x318064, 0x509264],
    [0x195550, 0x1b645e, 0x277b67, 0x358b72],
    [0x29523c, 0x357449, 0x478858, 0x6b9956],
  ][variant % 3]
  m.round([0, 1.67, 0], 3.34, 0.224, 0.12, wood, 8)
  for (let j = 0; j < 4; j++) {
    const ground = 0.87 + j * 0.88,
      top = 3.31 + j * 0.829,
      r = 1.355 - j * 0.209
    const count = 20 - j * 2
    const edge: Point[] = [],
      middle: Point[] = []
    const apex: Point = [0.055 * m.random(), top, 0.092 * m.random()]
    for (let k = 0; k < count; k++) {
      const a = (TAU * k) / count + j * 0.57
      const radius = r * ((k % 2 ? 0.81 : 1) + m.random() * 0.089)
      const x = radius * Math.cos(a),
        z = radius * Math.sin(a)
      const y = ground + 0.17 * m.random() + (k % 2 ? 0.17 : 0)
      edge.push([x, y, z])
      middle.push([x * 0.55, y + (top - ground) * 0.303, z * 0.55])
    }
    for (let k = 0; k < count; k++) {
      const n = (k + 1) % count,
        tone = 0.88 + m.random() * 0.24
      m.quad(edge[n], edge[k], middle[k], middle[n], greens[j], tone)
      m.tri(middle[n], middle[k], apex, greens[j], tone * 1.01)
      m.tri(edge[k], edge[n], [0, ground + 0.16, 0], greens[j], 0.53)
    }
  }
}

function tree(m: Model, variant: number) {
  const palette = [
    [0x447436, 0x6c963a, 0x81a940, 0xa9c64b],
    [0x427c43, 0x599443, 0x74ae46, 0x97c751],
    [0x4d773a, 0x658339, 0x859f3f, 0xadbc48],
    [0x994628, 0xc65723, 0xe78231, 0xf4a934],
  ][variant % 4]
  m.round([0, 1.24, 0], 2.48, 0.285, 0.167, wood, 7)
  m.beam([0, 1.71, 0], [0.172, 3.9, -0.26], 0.281, wood)
  for (let j = 0; j < 6; j++)
    m.at([0, 0, 0], [0, (j * TAU) / 6, 0], () => {
      const height = 2.604 + m.random() * 0.726
      m.beam([0, 1.44 + 0.34 * m.random(), 0], [0, height, 1.093], 0.159, wood)
      m.beam([0, 0.561, 0], [0, 0.031, 0.592], 0.203, wood)
      m.stone([0, height, 1.109], [0.996, 0.841, 1.004], palette[j % 2], true)
      m.stone([0, height + 0.419, 1.076], [0.823, 0.782, 0.803], palette[(j % 2) + 1])
      m.stone([0.459, height + 0.796, 0.614], [0.869, 0.766, 0.861], palette[(j % 2) + 2], true)
    })
  m.stone([0, 4.056, 0], [1.117, 0.953, 1.163], palette[3], true)
}

function bush(m: Model, variant: number) {
  const green = [
    [0x3a763a, 0x55923f, 0x7cac46],
    [0x306452, 0x3b8451, 0x5fa550],
    [0x426a2c, 0x628939, 0x8fac44],
  ][variant % 3]
  m.stone([0, 0.449, 0], [0.728, 0.656, 0.682], green[1], true)
  for (let j = 0; j < 6; j++) {
    const a = (TAU * j) / 6
    m.stone(
      [0.526 * Math.sin(a), 0.261 + 0.171 * m.random(), 0.483 * Math.cos(a)],
      [0.406, 0.412, 0.408],
      green[j % 2],
    )
    m.stone(
      [0.419 * Math.sin(a), 0.528 + 0.177 * m.random(), 0.33 * Math.cos(a)],
      [0.387, 0.312, 0.376],
      green[(j % 2) + 1],
    )
  }
}

function flowers(m: Model, variant: number) {
  const color = [0xffefc1, 0xffaf2e, 0xe85655, 0x9985eb, 0xf07f9a][variant % 5]
  for (let j = 0; j < 12; j++) {
    const a = (TAU * j) / 12
    const r = 0.491 * Math.sqrt(m.random()),
      x = Math.cos(a) * r,
      z = Math.sin(a) * r
    const h = 0.21 + m.random() * 0.223
    m.beam([x, 0, z], [x + 0.04, h, z], 0.027, 0x48733e)
    m.beam([x, 0.01, z], [x + 0.184 * Math.cos(a), h * 0.69, z + 0.134 * Math.sin(a)], 0.062, 0x78a635)
    petals(m, x + 0.04, h, z, color, 0.075 + m.random() * 0.034)
  }
}

function lantern(m: Model) {
  m.round([0, 0.093, 0], 0.186, 0.273, 0.26, 0x655b52, 8)
  m.round([0, 0.336, 0], 0.309, 0.187, 0.131, iron)
  m.round([0, 1.491, 0], 2.087, 0.102, 0.074, iron)
  for (const h of [0.502, 2.401]) m.round([0, h, 0], 0.086, 0.134, 0.127, brass)
  m.round([0, 2.557, 0], 0.152, 0.136, 0.293, iron, 6)
  m.round([0, 2.854, 0], 0.459, 0.206, 0.27, 0xffd166, 6)
  for (let i = 0; i < 6; i++)
    m.at([0, 0, 0], [0, (i * TAU) / 6, 0], () => {
      m.beam([0, 2.591, 0.206], [0, 3.087, 0.277], 0.053, iron)
    })
  m.round([0, 3.088, 0], 0.081, 0.36, 0.361, iron, 6)
  m.round([0, 3.231, 0], 0.242, 0.359, 0.056, 0x395867, 6)
  m.stone([0, 3.381, 0], [0.094, 0.12, 0.094], brass)
}

function fence(m: Model) {
  for (const x of [-1.388, 1.388]) {
    m.box([x, 0.489, 0], [0.215, 0.978, 0.215], oak)
    m.round([x, 1.049, 0], 0.155, 0.17, 0.04, 0xb6743e, 4, Math.PI / 4)
  }
  for (const y of [0.332, 0.796]) {
    m.box([0, y, 0.066], [2.935, 0.167, 0.141], 0xa46438)
    for (const s of [-1, 1]) m.box([s * 1.384, y, 0.145], [0.067, 0.065, 0.019], dark, Math.PI / 4)
  }
}

function stall(m: Model, variant: number) {
  const striped = [0xcb4332, 0x248787, 0xd7861f, 0xc45536][variant % 4]
  for (const s of [-1, 1]) {
    m.box([s * 1.551, 1.137, 0.819], [0.139, 2.274, 0.146], wood)
    m.box([s * 1.551, 1.431, -0.796], [0.139, 2.862, 0.146], wood)
    m.beam([s * 1.551, 2.807, -0.801], [s * 1.551, 2.185, 0.83], 0.118, oak)
  }
  m.box([0, 0.471, 0.204], [3.301, 0.941, 1.47], wood)
  for (let j = -6; j <= 6; j++)
    m.box([j * 0.245, 0.483, 0.946], [0.234, 0.826, 0.069], oak, 0, 0.85 + m.random() * 0.35)
  m.box([0, 0.933, 0.19], [3.457, 0.143, 1.732], 0xb87743)
  m.box([0, 2.205, 0.787], [3.557, 0.124, 0.136], wood)
  for (let j = -5; j <= 5; j++) {
    const x = j * 0.341,
      color = j % 2 ? striped : 0xffecc0
    m.at([x, 2.598, 0], [0.34, 0, 0], () => m.box([0, 0, 0], [0.341, 0.068, 2.314], color))
    m.box([x, 2.126, 1.087], [0.341, 0.238, 0.033], color)
    m.at([x, 2.012, 1.087], [Math.PI / 2, 0, 0], () => m.round([0, 0, 0], 0.031, 0.168, 0.168, color, 10))
  }
  for (let i = -1; i <= 1; i++) {
    m.at([i * 1.048, 1.02, 0.354], [0.158, 0, 0], () => {
      m.box([0, 0.1, 0], [0.956, 0.212, 0.889], 0x784429)
      for (const s of [-1, 1]) m.box([0, 0.217, s * 0.431], [0.979, 0.092, 0.074], 0xc88655)
      for (let j = 0; j < 12; j++) {
        const fruit = [0xd9411e, 0xfbbd2d, 0x8bbf42][i + 1]
        m.stone(
          [((j % 4) - 1.5) * 0.218, 0.258 + 0.073 * m.random(), (Math.floor(j / 4) - 1) * 0.223],
          [0.127, 0.131, 0.126],
          fruit,
        )
      }
    })
  }
}

function rock(m: Model) {
  m.stone([0, 0.288, 0], [0.792, 0.657, 0.624], m.pick([0x999887, 0x979a94, 0xada895]), true)
  m.stone([0.487, 0.087, 0.271], [0.361, 0.281, 0.34], 0xb5ad96)
}

const recipes: Record<PropKind, (model: Model, variant: number) => void> = {
  cottage,
  tower,
  door,
  pine,
  tree,
  bush,
  flowers,
  rock,
  fountain,
  fence,
  lantern,
  stall,
}
const geometries = new Map<string, T.BufferGeometry>()
const surface = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 })

/** A fresh object with shared geometry. Local +Z faces the street, +Y is up. Dimensions are in meters. */
export function createProp(kind: PropKind, variant = 0): T.Object3D {
  if (!Object.hasOwn(recipes, kind)) throw new RangeError("Unknown prop kind")
  if (!Number.isSafeInteger(variant)) throw new RangeError("Prop variant must be a safe integer")
  const index = Math.abs(variant) % 60
  const key = kind + "-" + index
  let geometry = geometries.get(key)
  if (!geometry) {
    const model = new Model(index)
    recipes[kind](model, index)
    geometry = model.geometry()
    geometry.name = key
    geometries.set(key, geometry)
  }
  const prop = new T.Mesh(geometry, surface)
  prop.name = kind
  prop.castShadow = true
  prop.receiveShadow = true
  return prop
}
