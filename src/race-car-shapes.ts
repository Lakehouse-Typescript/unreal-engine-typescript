import * as T from "three"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"

export type Point = [number, number, number]
export type Surface = (u: number, v: number) => Point
export const tau = 2 * Math.PI
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const unit = (a: number, power: number) =>
  Math.abs(a) < 1e-12 ? 0 : Math.sign(a) * Math.abs(a) ** power
export const black = 0x16191f,
  weave = 0x262931,
  steel = 0x646772,
  white = 0xf4f4f3
export type Finish = "paint" | "carbon" | "metal" | "rubber" | "decal" | "visor"
export type Print = [number, number, number, number]

export function finishes(hero: boolean, atlas?: T.Texture) {
  const material = (roughness: number, metalness: number) =>
    new T.MeshStandardMaterial({
      roughness,
      metalness,
      vertexColors: true,
      side: T.DoubleSide,
    })
  const paint = hero
    ? new T.MeshPhysicalMaterial({
        roughness: 0.194,
        metalness: 0.32,
        clearcoat: 0.82,
        clearcoatRoughness: 0.175,
        vertexColors: true,
        side: T.DoubleSide,
      })
    : material(0.44, 0.22)
  return {
    paint,
    carbon: hero ? material(0.39, 0.38) : paint,
    metal: hero ? material(0.245, 0.78) : paint,
    rubber: hero ? material(0.73, 0.01) : paint,
    visor: hero ? material(0.105, 0.78) : paint,
    decal: atlas
      ? new T.MeshBasicMaterial({
          map: atlas,
          vertexColors: true,
          side: T.DoubleSide,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
        })
      : paint,
  }
}

interface Buffers {
  xyz: number[]
  normals: number[]
  colors: number[]
  uv: number[]
  index: number[]
}

/** One static draw per finish, including all arms, fasteners and decals. */
export class Parts {
  private batches = new Map<T.Material, Buffers>()
  constructor(
    readonly materials: ReturnType<typeof finishes>,
    readonly hero: boolean,
  ) {}
  private add(g: T.BufferGeometry, color: number, finish: Finish, matrix?: T.Matrix4, print?: Print) {
    const material = this.materials[finish]
    if (matrix) g.applyMatrix4(matrix)
    let data = this.batches.get(material)
    if (!data) {
      data = { xyz: [], normals: [], colors: [], uv: [], index: [] }
      this.batches.set(material, data)
    }
    const base = data.xyz.length / 3,
      rgb = new T.Color(color)
    const { position, normal, uv } = g.attributes
    for (let i = 0; i < position.count; i++) {
      data.xyz.push(position.getX(i), position.getY(i), position.getZ(i))
      data.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      data.colors.push(rgb.r, rgb.g, rgb.b)
      if (print)
        data.uv.push((print[0] + print[2] * uv.getX(i)) / 2048, 1 - (print[1] + print[3] * uv.getY(i)) / 2048)
    }
    const index = g.index
    for (let i = 0; i < (index?.count ?? position.count); i++)
      data.index.push(base + (index ? index.getX(i) : i))
  }
  bake(parent: T.Group, name: string) {
    for (const [material, b] of this.batches) {
      const g = new T.BufferGeometry()
      g.setAttribute("position", new T.Float32BufferAttribute(b.xyz, 3))
      g.setAttribute("normal", new T.Float32BufferAttribute(b.normals, 3))
      g.setAttribute("color", new T.Float32BufferAttribute(b.colors, 3))
      if (b.uv.length) g.setAttribute("uv", new T.Float32BufferAttribute(b.uv, 2))
      g.setIndex(b.index)
      const mesh = new T.Mesh(g, material)
      mesh.name = name
      mesh.receiveShadow = true
      mesh.castShadow = !material.transparent
      parent.add(mesh)
    }
    this.batches.clear()
  }
  patch(
    sample: Surface,
    uSteps: number,
    vSteps: number,
    color: number,
    finish: Finish = "paint",
    print?: Print,
  ) {
    const xyz: number[] = [],
      index: number[] = [],
      uv: number[] = []
    // Weld the seam of a closed section and collapse radial caps to a
    // triangle fan. This also keeps all exported normals well defined.
    const vertices: number[] = []
    for (let j = 0; j <= vSteps; j++) {
      const first = xyz.length / 3
      for (let i = 0; i <= uSteps; i++) {
        const [x, y, z] = sample(i / uSteps, j / vSteps)
        if (
          !print &&
          i &&
          Math.abs(x - xyz[first * 3]) + Math.abs(y - xyz[first * 3 + 1]) + Math.abs(z - xyz[first * 3 + 2]) <
            1e-8
        ) {
          vertices.push(first)
        } else {
          vertices.push(xyz.length / 3)
          xyz.push(x, y, z)
          if (print) uv.push(i / uSteps, j / vSteps)
        }
      }
    }
    for (let j = 0; j < vSteps; j++)
      for (let i = 0; i < uSteps; i++) {
        const a = j * (uSteps + 1) + i,
          b = a + uSteps + 1
        if (vertices[a] !== vertices[a + 1]) index.push(vertices[a], vertices[b], vertices[a + 1])
        if (vertices[b] !== vertices[b + 1]) index.push(vertices[b], vertices[b + 1], vertices[a + 1])
      }
    const geo = new T.BufferGeometry()
    geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3))
    if (print) geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2))
    geo.setIndex(index)
    geo.computeVertexNormals()
    this.add(geo, color, finish, undefined, print)
  }
  label(print: Print, sample: Surface, u = 1, v = 1, color = 0xffffff) {
    if (this.materials.decal === this.materials.paint) return
    this.patch(sample, u, v, color, "decal", print)
  }
  box(p: Point, size: Point, color: number, finish: Finish = "carbon", tilt: Point = [0, 0, 0], radius = 0) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(...tilt, "YXZ"))
    const g = radius && this.hero ? new RoundedBoxGeometry(...size, 1, radius) : new T.BoxGeometry(...size)
    this.add(g, color, finish, new T.Matrix4().makeRotationFromQuaternion(q).setPosition(...p))
  }
  rounded(p: Point, radii: Point, color: number, finish: Finish = "paint") {
    const g = new T.SphereGeometry(1, this.hero ? 24 : 10, this.hero ? 16 : 6)
    this.add(g, color, finish, new T.Matrix4().makeScale(...radii).setPosition(...p))
  }
  arm(a: Point, b: Point, radius: number, color = weave, finish: Finish = "carbon", flat = 1) {
    const start = new T.Vector3(...a),
      to = new T.Vector3(...b)
    const dir = to.clone().sub(start)
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.clone().normalize())
    const g = new T.CylinderGeometry(radius, radius, dir.length(), this.hero ? 10 : 5)
    this.add(g, color, finish, new T.Matrix4().compose(start.lerp(to, 0.5), q, new T.Vector3(1, 1, flat)))
  }
  pipe(points: Point[], r: number, color = weave, finish: Finish = "carbon") {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
    this.add(
      new T.TubeGeometry(path, (points.length - 1) * (this.hero ? 4 : 2), r, this.hero ? 10 : 5),
      color,
      finish,
    )
  }
}

// A station specifies fore/aft position, center X, floor, crown and half-width.
// Interpolate each dimension with monotone Hermite tangents to keep the surface
// fair around the tight changes in section at the intakes and the nose tip.
export type Station = [number, number, number, number, number]
export function body(section: Station[], power = 0.69) {
  const slope = (i: number, k: number) =>
    (section[i + 1][k] - section[i][k]) / (section[i + 1][0] - section[i][0])
  const gradient = section.map((_, i) =>
    [0, 1, 2, 3, 4].map((k) => {
      if (!i) return slope(0, k)
      if (i === section.length - 1) return slope(i - 1, k)
      const a = slope(i - 1, k),
        b = slope(i, k)
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
    }),
  )
  return (z: number, theta: number, offset = 0): Point => {
    let i = 0
    while (i < section.length - 2 && section[i + 1][0] < z) i++
    const a = section[i],
      b = section[i + 1],
      d = b[0] - a[0],
      t = T.MathUtils.clamp((z - a[0]) / d, 0, 1)
    const value = (k: number) =>
      mix(a[k], b[k], t * t * (3 - 2 * t)) +
      d * t * (1 - t) * ((1 - t) * gradient[i][k] - t * gradient[i + 1][k])
    const low = value(2),
      high = value(3)
    return [
      value(1) + (value(4) + offset) * unit(Math.sin(theta), power),
      (low + high) / 2 + ((high - low) / 2 + offset) * unit(Math.cos(theta), power),
      z,
    ]
  }
}

export function shell(m: Parts, sections: Station[], color: number, finish: Finish = "paint", power = 0.69) {
  const loft = body(sections, power)
  const count = m.hero ? 32 : 12
  const first = sections[0][0],
    last = sections[sections.length - 1][0]
  const at = (v: number) => {
    const t = v * (sections.length - 1),
      i = Math.min(Math.floor(t), sections.length - 2)
    return mix(sections[i][0], sections[i + 1][0], t - i)
  }
  m.patch((u, v) => loft(at(v), tau * u), count, (sections.length - 1) * (m.hero ? 4 : 1), color, finish)
  for (const z of [first, last]) {
    const center = loft(z, 0),
      bottom = loft(z, Math.PI)
    m.patch(
      (u, v) => {
        const [x, y] = loft(z, u * tau)
        return [mix(center[0], x, v), mix((center[1] + bottom[1]) / 2, y, v), z]
      },
      count,
      1,
      color,
      finish,
    )
  }
  return loft
}
