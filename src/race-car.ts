import * as T from "three"
import type { TyreCompound } from "./vehicle.js"
import type { Suspension } from "./suspension.js"
import {
  Parts,
  black,
  finishes,
  mix,
  shell,
  steel,
  tau,
  unit,
  weave,
  white,
  type Point,
  type Station,
} from "./race-car-shapes.js"
import { apex, crest, makeDecals, micro, numberPlate, veloce, wheel } from "./race-car-decals.js"

const charcoal = 0x101114,
  gold = 0xffce44

function tire(m: Parts, side: number, rear: boolean) {
  const h = rear ? 0.197 : 0.157
  const radial = (x: number, r: number, t: number): Point => [x * side, r * Math.cos(t), r * Math.sin(t)]
  const ring = (
    a: number,
    r: number,
    b: number,
    s: number,
    color: number,
    finish: "rubber" | "metal" | "carbon" | "paint" = "rubber",
  ) => m.patch((u, v) => radial(mix(a, b, v), mix(r, s, v), tau * u), m.hero ? 64 : 22, 1, color, finish)
  const profile = m.hero
    ? [
        [-h, 0.228],
        [-h, 0.301],
        [-h + 0.002, 0.327],
        [-h + 0.008, 0.343],
        [-h + 0.022, 0.355],
        [-h + 0.038, 0.359],
        [0, 0.36],
        [h - 0.038, 0.359],
        [h - 0.022, 0.355],
        [h - 0.008, 0.343],
        [h - 0.002, 0.327],
        [h, 0.301],
        [h, 0.228],
      ]
    : [
        [-h, 0.228],
        [-h, 0.325],
        [-h + 0.026, 0.36],
        [h - 0.026, 0.36],
        [h, 0.325],
        [h, 0.228],
      ]
  m.patch(
    (u, v) => {
      const t = v * (profile.length - 1),
        i = Math.min(profile.length - 2, Math.floor(t))
      const [x, r] = profile[i],
        [y, s] = profile[i + 1]
      return radial(mix(x, y, t - i), mix(r, s, t - i), tau * u)
    },
    m.hero ? 64 : 22,
    profile.length - 1,
    0x232328,
    "rubber",
  )
  ring(h, 0.23, h - 0.018, 0.209, steel, "metal")
  ring(h - 0.018, 0.211, h - 0.026, 0.042, 0x282933, "carbon")
  ring(h - 0.026, 0.045, h + 0.002, 0.028, side > 0 ? 0xe03f32 : 0x37a1d0, "metal")
  ring(h + 0.002, 0.029, h + 0.002, 0, 0x111111, "metal")
  ring(-h, 0.23, -h, 0, black, "carbon")
  if (m.hero) {
    ring(h + 0.0001, 0.24, h + 0.0001, 0.249, 0x2a2b31)
    ring(h + 0.0005, 0.254, h + 0.0005, 0.258, 0xb1882d)
    ring(h - 0.001, 0.329, h - 0.001, 0.332, 0x35353b)
    ring(h - 0.017, 0.202, h - 0.017, 0.206, 0x898a8b, "metal")
    ring(h - 0.021, 0.096, h - 0.021, 0.103, 0x474752, "metal")
    ring(h - 0.019, 0.062, h - 0.019, 0.07, black, "metal")
    for (let i = 0; i < 14; i++) {
      const a = (i * tau) / 14
      m.patch(
        (u, v) => radial(h - 0.016, 0.118 + v * 0.077, a + 0.148 * u + 0.09 * v),
        2,
        1,
        0x090b0f,
        "carbon",
      )
    }
    for (let i = 0; i < 7; i++) {
      const a = (i * tau) / 7
      m.arm(radial(h - 0.027, 0.052, a), radial(h - 0.013, 0.052, a), 0.006, steel, "metal")
    }
    m.label(wheel, (u, v) => [side * (h + 0.002), 0.36 * (1 - 2 * v), side * 0.36 * (1 - 2 * u)])
  } else ring(h + 0.001, 0.287, h + 0.001, 0.302, 0xf7bd3a)
}

function suspension(m: Parts, s: number, z: number, rear: boolean) {
  const outside = rear ? 0.63 : 0.71
  // Pick-up points lie inside the monocoque and gearbox fairing, even where
  // the nose narrows ahead of the axle.
  for (const upper of [false, true]) {
    for (const dz of [-0.303, 0.352]) {
      const y = rear ? (upper ? 0.379 : 0.251) : dz < 0 ? (upper ? 0.374 : 0.288) : upper ? 0.445 : 0.243
      m.arm([s * 0.074, y, z + dz], [s * outside, upper ? 0.406 : 0.215, z], 0.0165, black, "carbon", 1.71)
    }
  }
  m.arm([s * 0.095, rear ? 0.387 : 0.451, z + 0.17], [s * outside, 0.212, z - 0.044], 0.015, weave)
  m.arm([s * 0.081, 0.304, z - 0.152], [s * outside, 0.31, z - 0.132], 0.014, black)
  if (rear) m.arm([s * 0.14, 0.358, z], [s * 0.687, 0.358, z], 0.032, charcoal)
  if (!m.hero) return
  m.rounded([s * (outside - 0.052), 0.344, z], [0.054, 0.187, 0.185], black, "carbon")
  for (const h of [0.28, 0.44])
    m.arm([s * (outside - 0.03), h, z], [s * (outside + 0.069), h, z], 0.048, steel, "metal")
  if (!rear) {
    m.box([s * 0.667, 0.49, z + 0.137], [0.025, 0.21, 0.169], black, "carbon", [0.148, 0, 0], 0.013)
    m.box([s * 0.655, 0.48, z + 0.13], [0.019, 0.023, 0.137], weave, "metal")
  }
}

function floor(m: Parts) {
  const deck: Station[] = [
    [-1.162, 0, 0.067, 0.099, 0.291],
    [-0.947, 0, 0.049, 0.096, 0.577],
    [-0.76, 0, 0.042, 0.102, 0.796],
    [0.549, 0, 0.046, 0.107, 0.787],
    [1.16, 0, 0.055, 0.131, 0.819],
    [1.341, 0, 0.054, 0.148, 0.784],
    [1.446, 0, 0.051, 0.157, 0.54],
    [2.214, 0, 0.156, 0.233, 0.524],
    [2.38, 0, 0.176, 0.248, 0.483],
  ]
  shell(m, deck, black, "carbon", 0.28)
  for (const s of [-1, 1]) {
    m.pipe(
      [
        [s * 0.656, 0.11, -0.868],
        [s * 0.785, 0.13, -0.516],
        [s * 0.794, 0.135, 0.423],
        [s * 0.814, 0.156, 1.04],
        [s * 0.701, 0.167, 1.345],
      ],
      0.025,
      weave,
    )
    m.box([s * 0.46, 0.181, 1.959], [0.029, 0.16, 0.833], black, "carbon", [-0.125, 0, 0])
    if (m.hero) {
      for (let j = 0; j < 4; j++) {
        const x = 0.27 + j * 0.116
        m.box([s * x, 0.157, -0.849 + 0.044 * j], [0.012, 0.123, 0.441], weave, "carbon", [
          0.101,
          s * 0.593,
          0,
        ])
      }
      for (let j = 0; j < 3; j++) {
        const x = 0.112 + j * 0.105
        m.box([s * x, 0.146, 2.071], [0.017, 0.158, 0.637], weave, "carbon", [-0.104, 0, 0])
      }
    }
  }
}

// Thin, cambered aerofoil sections swept upwards towards the endplates.
function frontWing(m: Parts, color: number) {
  for (let j = 0; j < (m.hero ? 4 : 3); j++) {
    const chord = j === 0 ? 0.254 : 0.133
    const paint = j === 1 ? color : j === 3 ? black : weave
    const profile = (u: number, v: number, lower: boolean): Point => {
      const x = (2 * u - 1) * (0.976 - 0.007 * j),
        f = Math.abs(x)
      const sweep = 0.113 * f ** 2 + 0.029 * Math.sin(2.44 * f)
      const rise = 0.028 * f + 0.023 * Math.sin(3.9 * f - 0.65) + 0.046 * f ** 8
      const z = (j === 0 ? -2.807 : -2.632 + 0.089 * (j - 1)) + sweep + v * chord
      const y =
        (j === 0 ? 0.092 : 0.146 + 0.049 * (j - 1)) +
        rise +
        v * (j === 0 ? 0.047 : 0.065) +
        0.012 * Math.sin(Math.PI * v)
      const thickness = (j === 0 ? 0.023 : 0.013) * Math.sqrt(1 - (2 * v - 1) ** 2)
      return [x, y + (lower ? -1 : 1) * thickness, z]
    }
    for (const lower of [false, true])
      m.patch(
        (u, v) => profile(u, v, lower),
        m.hero ? 32 : 12,
        m.hero ? 8 : 3,
        paint,
        j === 1 ? "paint" : "carbon",
      )
    if (m.hero && (j === 0 || j === 3))
      m.patch(
        (u, v) => {
          const [x, y, z] = profile(u, (j === 3 ? 0.795 : 0.035) + 0.057 * v, false)
          return [x, y + 0.001, z]
        },
        32,
        2,
        white,
      )
  }
  for (const s of [-1, 1]) {
    m.patch(
      (u, v) => {
        const z = mix(-2.672, -2.145, u)
        return [
          s * (0.978 + u * 0.009 - 0.027 * v),
          mix(0.081 + 0.019 * u, 0.174 + 0.171 * Math.sin(u * 1.633) + 0.027 * u, v),
          z,
        ]
      },
      10,
      2,
      color,
    )
    m.pipe(
      [
        [s * 0.978, 0.082, -2.662],
        [s * 0.984, 0.089, -2.351],
        [s * 0.986, 0.092, -2.122],
      ],
      0.013,
      black,
    )
    for (const mag of [0.326, 0.761])
      m.box(
        [s * mag, 0.215, -2.456 + (mag - 0.3) * 0.234],
        [0.011, 0.175, 0.027],
        weave,
        "carbon",
        [0.04, 0, 0],
      )
    if (m.hero)
      m.label(crest, (u, v) => [
        s * (0.982 + 0.003 * v),
        0.235 - v * 0.064,
        s === 1 ? -2.187 - u * 0.253 : -2.44 + u * 0.253,
      ])
  }
}

function rearWing(m: Parts, color: number) {
  for (const s of [-1, 1]) {
    m.pipe(
      [
        [s * 0.073, 0.34, 1.87],
        [s * 0.077, 0.574, 2.04],
        [s * 0.081, 0.81, 2.358],
        [s * 0.085, 0.863, 2.361],
      ],
      0.032,
      black,
    )
    // One continuous endplate, with a swept leading edge and a carbon heel.
    const panel = (u: number, v: number, offset = 0): Point => {
      const lead = 2.107 - 0.056 * Math.sin(v * Math.PI) + 0.089 * v ** 6
      return [s * (0.513 + offset), 0.401 + 0.583 * v, mix(lead, 2.577 + 0.053 * v, u)]
    }
    m.patch((u, v) => panel(u, v), 4, 10, black, "carbon")
    m.patch((u, v) => panel(u, mix(0.513 + 0.078 * u, 0.96, v), 0.002), 4, 8, color)
    m.patch((u, v) => panel(u, 0.513 + 0.078 * u + 0.024 * v, 0.003), 4, 1, white)
    m.label(
      numberPlate,
      (u, v) => panel(s === 1 ? 0.844 - 0.564 * u : 0.28 + 0.564 * u, 0.899 - 0.262 * v, 0.005),
      6,
      3,
    )
    m.box([s * 0.503, 0.589, 2.577], [0.024, 0.307, 0.033], 0x8c1117, "paint", [0.09, 0, 0], 0.006)
    m.box([s * 0.498, 0.518, 2.307], [0.034, 0.055, 0.455], weave, "carbon", [0.02, 0, 0], 0.009)
    m.box([s * 0.502, 0.434, 2.267], [0.018, 0.472, 0.231], black, "carbon", [-0.279, 0, 0], 0.009)
  }
  const main = (u: number, v: number): Point => {
    const x = (u * 2 - 1) * 0.513
    return [
      x,
      0.695 + 0.098 * v + 0.074 * v ** 2 + 0.083 * (2 * x) ** 6,
      2.064 + 0.392 * v + 0.093 * (2 * x) ** 4,
    ]
  }
  for (const sign of [-1, 1])
    m.patch(
      (u, v) => {
        const [x, y, z] = main(u, v)
        return [x, y + sign * 0.024 * Math.sin(Math.PI * v) ** 0.65, z]
      },
      m.hero ? 24 : 12,
      6,
      black,
      "carbon",
    )
  m.box([0, 0.886, 2.533], [1.026, 0.203, 0.043], color, "paint", [0.556, 0, 0], 0.017)
  m.box([0, 0.982, 2.587], [1.026, 0.026, 0.064], black, "carbon", [0.332, 0, 0], 0.009)
  m.label(apex, (u, v) => [(u - 0.5) * 0.798, 0.931 - v * 0.116, 2.586 - v * 0.071])
  m.box([0, 0.492, 2.19], [0.935, 0.059, 0.18], black, "carbon", [0.414, 0, 0])
  if (m.hero) {
    m.box([0, 0.907, 2.383], [0.047, 0.046, 0.242], weave, "carbon", [-0.057, 0, 0], 0.015)
    m.box([0, 0.837, 2.283], [0.024, 0.139, 0.035], steel, "metal", [-0.176, 0, 0])
  }
}

function chassis(m: Parts, color: number) {
  const nose = shell(
    m,
    [
      [-2.716, 0, 0.126, 0.161, 0.041],
      [-2.645, 0, 0.122, 0.229, 0.094],
      [-2.431, 0, 0.17, 0.284, 0.113],
      [-2.075, 0, 0.252, 0.399, 0.141],
      [-1.559, 0, 0.246, 0.5, 0.203],
      [-1.296, 0, 0.164, 0.553, 0.242],
      [-0.927, 0, 0.087, 0.586, 0.286],
      [-0.616, 0, 0.082, 0.603, 0.313],
      [-0.158, 0, 0.092, 0.589, 0.344],
      [0.314, 0, 0.093, 0.593, 0.354],
      [0.923, 0, 0.133, 0.479, 0.336],
      [1.62, 0, 0.177, 0.417, 0.227],
      [2.03, 0, 0.215, 0.402, 0.171],
      [2.242, 0, 0.219, 0.394, 0.135],
    ],
    color,
    "paint",
    0.727,
  )
  for (const s of [-1, 1]) {
    m.patch(
      (u, v) => nose(mix(-2.615, -0.426, v), s * (0.566 + 0.075 * u + 0.553 * v ** 2), 0.002),
      2,
      m.hero ? 32 : 12,
      white,
    )
    m.patch(
      (u, v) => nose(mix(-2.58, -0.58, v), s * (0.684 + 0.21 * u + 0.531 * v ** 2), 0.002),
      3,
      m.hero ? 26 : 12,
      black,
      "carbon",
    )
    if (m.hero)
      m.label(
        veloce,
        (u, v) =>
          nose(s === 1 ? mix(-0.815, -1.404, u) : mix(-1.404, -0.815, u), s * (1.287 + 0.342 * v), 0.003),
        16,
        6,
      )
    m.arm([s * 0.07, 0.156, -2.629], [s * 0.108, 0.122, -2.609], 0.017, weave)
  }
  m.label(numberPlate, (u, v) => nose(-1.717 - v * 0.403, (0.5 - u) * 1.184, 0.002), 20, 9)
  m.label(crest, (u, v) => nose(-2.211 - v * 0.149, (0.5 - u) * 0.925, 0.002), 14, 6)
  m.label(apex, (u, v) => nose(-0.931 - v * 0.331, (0.5 - u) * 1.477, 0.002), 20, 7)
  if (m.hero) {
    m.arm([0, 0.545, -1.345], [0, 0.681, -1.291], 0.006, black)
    m.arm([0.047, 0.573, -1.041], [0.049, 0.687, -1.029], 0.005, black)
    m.arm([0, 0.604, -0.81], [0, 0.741, -0.831], 0.004, black)
  }
}

function sidepod(m: Parts, color: number, s: number) {
  const sections: Station[] = [
    [-0.737, 0.412, 0.323, 0.413, 0.138],
    [-0.637, 0.461, 0.243, 0.492, 0.203],
    [-0.519, 0.496, 0.163, 0.522, 0.226],
    [-0.27, 0.49, 0.121, 0.547, 0.264],
    [0.138, 0.452, 0.107, 0.545, 0.305],
    [0.56, 0.413, 0.123, 0.474, 0.324],
    [0.89, 0.357, 0.146, 0.344, 0.294],
    [1.173, 0.294, 0.13, 0.241, 0.209],
    [1.44, 0.213, 0.11, 0.19, 0.116],
  ].map(([z, x, l, h, w]) => [z, s * x, l, h, w])
  const pod = shell(m, sections, color, "paint", 0.632)
  // Swept intake, with a fine carbon lip around the recessed radiator.
  const cut = (u: number, v: number): Point => {
    const a = tau * u
    const x = 0.459 + 0.192 * unit(Math.sin(a), 0.586) * v
    const y = 0.382 + 0.083 * unit(Math.cos(a), 0.598) * v + 0.043 * (x - 0.45)
    return [s * x, y, -0.76 + 0.184 * (x - 0.455) - 0.097 * (y - 0.388)]
  }
  m.patch((u, v) => cut(u, v), m.hero ? 32 : 12, 1, 0x08090c, "carbon")
  m.patch((u, v) => cut(u, 1 + 0.12 * v), m.hero ? 32 : 12, 1, weave, "carbon")
  m.pipe(
    [
      [s * 0.277, 0.466, -0.728],
      [s * 0.463, 0.489, -0.721],
      [s * 0.648, 0.495, -0.687],
      [s * 0.679, 0.457, -0.637],
    ],
    0.016,
    color,
    "paint",
  )
  // The dark lower volume wraps under the shoulder and tapers into the floor.
  const seam = (v: number) => 1.889 - 0.657 * v + 0.279 * Math.sin(Math.PI * v)
  m.patch(
    (u, v) => pod(mix(-0.555, 1.424, v), s * mix(seam(v), 3.55, u), 0.003),
    m.hero ? 9 : 4,
    m.hero ? 26 : 10,
    black,
    "carbon",
  )
  m.patch(
    (u, v) => pod(mix(-0.554, 1.414, v), s * (seam(v) - 0.097 + 0.063 * u), 0.004),
    1,
    m.hero ? 26 : 10,
    white,
  )
  m.label(
    apex,
    (u, v) => pod(s === 1 ? mix(0.508, -0.298, u) : mix(-0.298, 0.508, u), s * (1.12 + 0.567 * v), 0.006),
    22,
    10,
  )
  m.label(
    micro,
    (u, v) => pod(s === 1 ? mix(0.346, -0.136, u) : mix(-0.136, 0.346, u), s * (1.765 + 0.089 * v), 0.007),
    16,
    3,
  )
  m.label(
    veloce,
    (u, v) => pod(s === 1 ? mix(0.487, -0.252, u) : mix(-0.252, 0.487, u), s * (0.064 + 0.523 * v), 0.003),
    17,
    8,
  )
  if (m.hero)
    for (let j = 0; j < 7; j++) {
      const z = 0.429 + 0.061 * j
      m.patch((u, v) => pod(z + 0.028 * u + 0.123 * v, s * (0.076 + 0.446 * v), 0.004), 1, 8, black, "carbon")
    }
}

function engineCover(m: Parts, color: number) {
  const hood = shell(
    m,
    [
      [0.114, 0, 0.43, 0.766, 0.197],
      [0.261, 0, 0.415, 0.949, 0.198],
      [0.376, 0, 0.382, 0.972, 0.192],
      [0.651, 0, 0.321, 0.882, 0.187],
      [0.998, 0, 0.234, 0.696, 0.189],
      [1.314, 0, 0.171, 0.536, 0.146],
      [1.756, 0, 0.191, 0.451, 0.093],
      [2.08, 0, 0.229, 0.422, 0.085],
    ],
    color,
    "paint",
    0.784,
  )
  for (const s of [-1, 1]) {
    m.patch(
      (u, v) => hood(mix(0.355, 1.772, v), s * (1.761 - 0.998 * v + 0.053 * u), 0.003),
      2,
      m.hero ? 26 : 9,
      white,
    )
    m.patch(
      (u, v) => hood(mix(0.413, 1.768, v), s * (1.853 - 1.003 * v + 0.214 * u), 0.002),
      3,
      m.hero ? 27 : 12,
      black,
      "carbon",
    )
    m.patch((u, v) => [s * 0.017, mix(0.458, 0.941 - 0.379 * u, v), 0.331 + u * 1.487], 6, 3, color)
    m.patch((u, v) => [s * 0.019, 0.943 - 0.383 * u - 0.041 * v, 0.331 + u * 1.487], 4, 1, black, "carbon")
    m.label(
      numberPlate,
      (u, v) => hood(s === 1 ? mix(0.879, 0.484, u) : mix(0.484, 0.879, u), s * (0.792 + 0.779 * v), 0.005),
      16,
      10,
    )
  }
  // Air scoop above the driver's head.
  const opening = (u: number, v: number): Point => {
    const a = tau * u
    const x = 0.129 * Math.sin(a) * (0.901 + 0.26 * Math.cos(a)) * v
    return [x, 0.854 + 0.089 * Math.cos(a) * v, 0.213 - 0.414 * (0.089 * Math.cos(a) * v)]
  }
  m.patch(opening, m.hero ? 34 : 12, 1, 0x08090a, "carbon")
  m.patch((u, v) => opening(u, 1 + v * 0.163), m.hero ? 34 : 12, 1, weave, "carbon")
  m.arm([0, 0.782, 0.236], [0, 0.948, 0.174], 0.007, steel, "metal")
  m.box([0, 0.968, 0.314], [0.042, 0.082, 0.085], black, "carbon", [0, 0, 0], 0.011)
  m.box([0, 0.996, 0.316], [0.324, 0.041, 0.086], gold, "paint", [0, 0, 0], 0.015)
  m.box([0, 0.996, 0.268], [0.058, 0.025, 0.013], charcoal)
  m.arm([0, 0.415, 1.937], [0, 0.448, 2.264], 0.069, steel, "metal")
  m.arm([0, 0.448, 2.263], [0, 0.45, 2.279], 0.057, 0x09090b)
}

function cockpit(m: Parts, color: number) {
  m.rounded([0, 0.555, -0.055], [0.279, 0.061, 0.534], 0x07090d, "rubber")
  m.patch(
    (u, v) => {
      const t = tau * u,
        f = 1 - 0.088 * v
      return [
        0.265 * f * Math.sin(t),
        0.584 + 0.018 * v + 0.032 * Math.cos(t),
        -0.082 + 0.489 * f * Math.cos(t),
      ]
    },
    m.hero ? 44 : 18,
    3,
    weave,
    "carbon",
  )
  m.rounded([0, 0.591, 0.184], [0.256, 0.097, 0.165], black, "carbon")
  for (const s of [-1, 1]) {
    m.pipe(
      [
        [s * 0.243, 0.582, 0.216],
        [s * 0.269, 0.807, 0.133],
        [s * 0.267, 0.89, -0.104],
        [s * 0.218, 0.96, -0.292],
        [s * 0.11, 0.958, -0.427],
        [0, 0.948, -0.472],
      ],
      0.027,
      black,
    )
    m.pipe(
      [
        [s * 0.246, 0.588, 0.218],
        [s * 0.268, 0.714, 0.171],
        [s * 0.272, 0.789, 0.084],
      ],
      0.034,
      color,
      "paint",
    )
    m.arm([s * 0.302, 0.522, -0.403], [s * 0.54, 0.632, -0.356], 0.017, weave)
    m.arm([s * 0.469, 0.493, -0.344], [s * 0.561, 0.632, -0.356], 0.011, charcoal)
    m.box([s * 0.562, 0.644, -0.364], [0.182, 0.07, 0.095], color, "paint", [0, -s * 0.208, 0], 0.028)
    m.box([s * 0.557, 0.648, -0.316], [0.148, 0.044, 0.016], steel, "metal", [0, -s * 0.208, 0], 0.007)
  }
  m.pipe(
    [
      [0, 0.589, -0.562],
      [0, 0.761, -0.508],
      [0, 0.947, -0.468],
    ],
    0.012,
    black,
  )
  m.rounded([0, 0.768, 0.022], [0.145, 0.16, 0.168], 0xffce37)
  m.rounded([0, 0.718, -0.053], [0.131, 0.095, 0.125], 0x27376a)
  function helmet(u: number, v: number, offset: number): Point {
    const a = (u - 0.5) * 3.327,
      f = Math.sqrt(1 - v * v)
    return [(0.147 * f + offset) * Math.sin(a), 0.768 + v * 0.165, 0.022 - (0.172 * f + offset) * Math.cos(a)]
  }
  m.patch((u, v) => helmet(u, -0.036 + v * 0.441, 0.006), m.hero ? 26 : 12, 3, 0x2b6988, "visor")
  m.patch((u, v) => helmet(u, 0.405 + v * 0.149, 0.006), m.hero ? 26 : 12, 2, black, "carbon")
  m.patch((u, v) => helmet(u, -0.231 + v * 0.156, 0.007), m.hero ? 26 : 12, 2, 0x195aa6)
  if (m.hero) {
    for (const s of [-1, 1]) {
      m.arm([s * 0.144, 0.794, 0.018], [s * 0.153, 0.794, 0.018], 0.032, black)
      m.arm([s * 0.153, 0.794, 0.018], [s * 0.159, 0.794, 0.018], 0.016, steel, "metal")
      m.pipe(
        [
          [s * 0.075, 0.854, -0.099],
          [s * 0.061, 0.918, -0.007],
          [s * 0.039, 0.92, 0.073],
          [s * 0.076, 0.851, 0.14],
        ],
        0.014,
        0x1b528a,
        "paint",
      )
    }
  }
}

export interface FormulaCar {
  root: T.Group
  /** Sprung frame. Attach the driver and cameras here. */
  body: T.Group
  /** Absolute wheel spin and steering angle in radians. Positive steering turns right. */
  update: (
    spinRadians: number,
    steerRadians: number,
    braking: boolean,
    boost: boolean,
    ride?: Pick<Suspension, "heave" | "pitch" | "roll" | "contact">,
  ) => void
}

/** A self-contained open-wheel car. The origin is on the road between the axles, with forward along -Z. */
export function createFormulaCar(
  color: number,
  number: number,
  detail: "hero" | "rival" = "hero",
  compound: TyreCompound = "medium",
): FormulaCar {
  const hero = detail === "hero"
  const materials = finishes(hero, hero ? makeDecals(number, compound) : undefined)
  const root = new T.Group()
  root.name = "Formula " + number
  const body = new T.Group()
  body.name = "Chassis"
  root.add(body)
  const m = new Parts(materials, hero)
  floor(m)
  chassis(m, color)
  cockpit(m, color)
  engineCover(m, color)
  frontWing(m, color)
  rearWing(m, color)
  const stem = new T.Group(),
    wheel = new T.Group()
  stem.position.set(0, 0.624, -0.389)
  stem.rotation.x = -0.4
  wheel.name = "Steering wheel"
  if (hero) {
    const controls = new Parts(materials, hero)
    controls.box([0, 0, 0], [0.305, 0.148, 0.046], weave, "carbon", [0, 0, 0], 0.016)
    for (const side of [-1, 1]) {
      controls.rounded([side * 0.15, 0.005, 0.024], [0.044, 0.059, 0.054], black, "rubber")
      controls.box(
        [side * 0.153, -0.008, 0.063],
        [0.073, 0.108, 0.042],
        0x21232b,
        "rubber",
        [0, 0, -side * 0.12],
        0.016,
      )
      controls.box(
        [side * 0.15, 0.015, 0.085],
        [0.067, 0.034, 0.006],
        color,
        "rubber",
        [0, 0, -side * 0.12],
        0.002,
      )
      controls.box(
        [side * 0.15, 0.016, 0.089],
        [0.028, 0.006, 0.002],
        white,
        "rubber",
        [0, 0, side * 0.126],
        0.0006,
      )
      controls.arm([side * 0.152, -0.026, 0.061], [side * 0.199, -0.111, 0.168], 0.043, black, "rubber")
      controls.arm([side * 0.16, -0.042, 0.077], [side * 0.168, -0.055, 0.09], 0.045, color, "rubber")
      controls.rounded([side * 0.126, 0.051, 0.043], [0.033, 0.016, 0.02], 0x191922, "rubber")
      for (let f = 0; f < 4; f++) {
        const x = side * (0.135 + 0.014 * f)
        controls.arm([x, 0.046, 0.071], [x, 0.064, 0.017], 0.008, 0x27272e, "rubber")
      }
      for (let i = 0; i < 3; i++) {
        const x = side * 0.104,
          y = 0.051 - i * 0.028
        controls.arm([x, y, 0.022], [x, y, 0.028], 0.009, [gold, 0x00a4ee, 0xfe341e][i], "paint")
      }
    }
    controls.bake(wheel, "Controls")
  }
  stem.add(wheel)
  body.add(stem)
  const wheels: T.Group[] = []
  for (const s of [-1, 1]) {
    sidepod(m, color, s)
    for (const rear of [false, true]) {
      const z = rear ? 1.757 : -1.757
      suspension(m, s, z, rear)
      const steering = new T.Group(),
        rim = new T.Group()
      steering.name = (rear ? "Rear" : "Front") + (s < 0 ? "Left" : "Right")
      steering.position.set(s * (rear ? 0.797 : 0.837), 0.36, z)
      steering.add(rim)
      const rubber = new Parts(materials, hero)
      tire(rubber, s, rear)
      rubber.bake(rim, "Tire")
      root.add(steering)
      wheels.push(steering)
    }
  }
  m.box([0, 0.306, 2.249], [0.167, 0.144, 0.107], black, "carbon", [0, 0, 0], 0.017)
  for (let j = 0; j < 4; j++) {
    m.box([0, 0.267 + j * 0.026, 2.318], [0.128, 0.006, 0.005], black, "carbon")
    m.box([-0.042 + j * 0.028, 0.307, 2.318], [0.004, 0.104, 0.005], black, "carbon")
  }
  m.bake(body, "Body")
  const rearLamp = new T.Mesh(
    new T.BoxGeometry(0.12, 0.102, 0.024),
    new T.MeshBasicMaterial({ color: 0x75060a }),
  )
  rearLamp.name = "Tail light"
  rearLamp.position.set(0, 0.305, 2.303)
  body.add(rearLamp)
  const ers = new T.Mesh(new T.BoxGeometry(0.174, 0.012, 0.011), new T.MeshBasicMaterial({ color: 0x2fffb7 }))
  ers.name = "ERS indicator"
  ers.position.set(0, 0.072, 0.021)
  ers.visible = false
  wheel.add(ers)
  const update: FormulaCar["update"] = (spin, steer, braking, boost, ride) => {
    body.position.y = ride?.heave ?? 0
    body.rotation.set(ride?.pitch ?? 0, 0, ride?.roll ?? 0)
    // The inner front wheel follows a smaller radius through a hairpin.
    const curvature = ride ? Math.tan(steer) / 3.514 : 0
    for (const wheel of wheels) {
      const front = wheel.position.z < 0
      const index = (front ? 0 : 2) + (wheel.position.x < 0 ? 0 : 1)
      wheel.position.y = 0.36 + (ride?.contact[index] ?? 0)
      if (front)
        wheel.rotation.y = ride ? -Math.atan2(Math.tan(steer), 1 - wheel.position.x * curvature) : -steer
      wheel.children[0].rotation.x = -spin
    }
    wheel.rotation.z = -Math.max(-1.26, Math.min(1.26, steer * 5))
    rearLamp.material.color.setHex(braking ? 0xff2600 : 0x75060a)
    ers.visible = boost
  }
  return { root, body, update }
}
