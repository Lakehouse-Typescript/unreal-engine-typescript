import * as T from "three"

export type Point = [number, number, number]
export const tau = Math.PI * 2

const swatches = new Map<number, T.Color>()
const rock = new T.IcosahedronGeometry(1).getAttribute("position")

/** Bake a neighborhood into one flat-shaded draw call. Local +Z follows the bow of a boat. */
export class Batch {
  private readonly positions: number[] = []
  private readonly colors: number[] = []
  private origin: Point = [0, 0, 0]
  private c = 1
  private s = 0
  private scale = 1

  pose(x: number, y: number, z: number, yaw = 0, scale = 1) {
    this.origin = [x, y, z]
    this.scale = scale
    this.c = Math.cos(yaw) * scale
    this.s = Math.sin(yaw) * scale
  }

  triangle(a: Point, b: Point, c: Point, paint: number, tone = 1) {
    let rgb = swatches.get(paint)
    if (!rgb) {
      rgb = new T.Color(paint)
      swatches.set(paint, rgb)
    }
    const [x, y, z] = this.origin
    for (const [u, v, w] of [a, b, c]) {
      this.positions.push(x + u * this.c + w * this.s, y + v * this.scale, z + w * this.c - u * this.s)
      this.colors.push(rgb.r * tone, rgb.g * tone, rgb.b * tone)
    }
  }
  quad(a: Point, b: Point, c: Point, d: Point, paint: number, tone = 1) {
    this.triangle(a, b, c, paint, tone)
    this.triangle(a, c, d, paint, tone)
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, paint: number, tone = 1) {
    const u = x - w / 2,
      v = x + w / 2,
      lo = y - h / 2,
      hi = y + h / 2,
      s = z - d / 2,
      t = z + d / 2
    this.quad([u, lo, t], [v, lo, t], [v, hi, t], [u, hi, t], paint, tone)
    this.quad([v, lo, s], [u, lo, s], [u, hi, s], [v, hi, s], paint, tone)
    this.quad([u, lo, s], [u, lo, t], [u, hi, t], [u, hi, s], paint, tone)
    this.quad([v, lo, t], [v, lo, s], [v, hi, s], [v, hi, t], paint, tone)
    this.quad([u, hi, t], [v, hi, t], [v, hi, s], [u, hi, s], paint, tone)
    this.quad([u, lo, s], [v, lo, s], [v, lo, t], [u, lo, t], paint, tone * 0.75)
  }
  pole(a: Point, b: Point, r: number, paint: number, top = r, sides = 4) {
    const axis = new T.Vector3(...b).sub(new T.Vector3(...a)).normalize()
    const u = new T.Vector3(Math.abs(axis.z) > 0.85 ? 1 : 0, 0, Math.abs(axis.z) > 0.85 ? 0 : 1)
      .cross(axis)
      .normalize()
    const v = axis.clone().cross(u)
    const at = (p: Point, h: number, k: number): Point => {
      const t = (k * tau) / sides,
        c = h * Math.cos(t),
        s = h * Math.sin(t)
      return [p[0] + c * u.x + s * v.x, p[1] + c * u.y + s * v.y, p[2] + c * u.z + s * v.z]
    }
    for (let i = 0; i < sides; i++) {
      const low = at(a, r, i),
        next = at(a, r, i + 1),
        upper = at(b, top, i)
      this.triangle(low, next, upper, paint)
      if (top > 0) this.triangle(upper, next, at(b, top, i + 1), paint)
    }
  }
  stone(x: number, y: number, z: number, w: number, h: number, d: number, paint: number) {
    const point = (i: number): Point => [x + rock.getX(i) * w, y + rock.getY(i) * h, z + rock.getZ(i) * d]
    for (let i = 0; i < rock.count; i += 3) this.triangle(point(i), point(i + 1), point(i + 2), paint)
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute("position", new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute("color", new T.Float32BufferAttribute(this.colors, 3))
    g.computeVertexNormals()
    this.positions.length = this.colors.length = 0
    return g
  }
  add(root: T.Group, name: string, material: T.Material, shadow = false) {
    if (!this.positions.length) return
    const mesh = new T.Mesh(this.geometry(), material)
    mesh.name = name
    mesh.castShadow = shadow
    mesh.receiveShadow = shadow
    root.add(mesh)
  }
}
