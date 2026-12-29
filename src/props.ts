import * as T from "three"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"

const colors = [0xe7d8b0, 0x435263, 0xe36b36, 0x478bc3]

/** Reinforced wooden shipping crate. The painted cross braces follow the chosen variant. */
export function crate(variant: number) {
  const group = new T.Group()
  const material = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.85 })
  const panel = material(0xae7043),
    frame = material(0xd59858),
    trim = material(colors[variant % 4])
  const shell = new T.Mesh(new RoundedBoxGeometry(0.946, 0.946, 0.946, 1, 0.025), panel)
  group.add(shell)
  for (let i = 0; i < 4; i++) {
    const side = new T.Group()
    side.rotation.y = (i * Math.PI) / 2
    for (const y of [-0.439, 0.439]) {
      const beam = new T.Mesh(new T.BoxGeometry(0.97, 0.095, 0.06), frame)
      beam.position.set(0, y, 0.461)
      side.add(beam)
    }
    for (const x of [-0.439, 0.439]) {
      const beam = new T.Mesh(new T.BoxGeometry(0.095, 0.784, 0.06), frame)
      beam.position.set(x, 0, 0.461)
      side.add(beam)
    }
    for (const sign of [-1, 1]) {
      const slat = new T.Mesh(new T.BoxGeometry(1.088, 0.081, 0.021), trim)
      slat.position.z = 0.476 + sign * 0.0055
      slat.rotation.z = (sign * Math.PI) / 4
      side.add(slat)
    }
    group.add(side)
  }
  for (const x of [-0.4, 0.4]) {
    const band = new T.Mesh(new T.BoxGeometry(0.087, 0.035, 0.91), trim)
    band.position.set(x, 0.475, 0)
    group.add(band)
  }
  group.position.y = 0.5
  return group
}
export function ball(variant: number) {
  const geo = new T.SphereGeometry(0.5, 28, 20).toNonIndexed()
  const p = geo.getAttribute("position")
  const rgb: number[] = []
  for (let i = 0; i < p.count; i += 3) {
    const u = Math.abs((p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3)
    const color = new T.Color(
      u > 0.22 && u < 0.34 ? (variant % 4 === 0 ? 0xca5135 : 0xffebbb) : colors[variant % 4],
    )
    for (let j = 0; j < 3; j++) rgb.push(color.r, color.g, color.b)
  }
  geo.setAttribute("color", new T.Float32BufferAttribute(rgb, 3))
  const sphere = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true }))
  sphere.position.y = 0.5
  return sphere
}
