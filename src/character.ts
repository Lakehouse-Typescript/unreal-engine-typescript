import * as T from "three"

const dark = 0x372638,
  boot = 0x552e22,
  skin = 0xcf8152,
  coat = 0xf4a92b,
  scarf = 0xc63d29,
  pack = 0x764028
/** An articulated trail guide in a waxed jacket, knit cap and rolled blanket. */
export function explorer() {
  const root = new T.Group()
  function joint(parent: T.Object3D, name: string, x: number, y: number, z: number) {
    const obj = new T.Group()
    obj.name = name
    obj.position.set(x, y, z)
    parent.add(obj)
    return obj
  }
  const body = joint(root, "Body", 0, 0, 0)
  const colors = new Map<number, T.MeshStandardMaterial>()
  function part(
    parent: T.Object3D,
    color: number,
    geometry: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
  ) {
    if (!colors.has(color)) colors.set(color, new T.MeshStandardMaterial({ color, flatShading: true }))
    const mesh = new T.Mesh(geometry, colors.get(color))
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  function block(
    parent: T.Object3D,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    return part(parent, color, new T.BoxGeometry(w, h, d), x, y, z)
  }
  function round(
    parent: T.Object3D,
    color: number,
    x: number,
    y: number,
    z: number,
    top: number,
    bottom: number,
    h: number,
  ) {
    return part(parent, color, new T.CylinderGeometry(top, bottom, h, 10), x, y, z)
  }
  for (const s of [-1, 1]) {
    const leg = joint(body, "Leg" + s, s * 0.134, 0.575, 0)
    round(leg, dark, 0, -0.21, 0, 0.125, 0.102, 0.42)
    round(leg, boot, 0, -0.42, 0, 0.125, 0.122, 0.18)
    block(leg, boot, 0, -0.493, -0.047, 0.235, 0.141, 0.327)
    block(leg, dark, 0, -0.552, -0.047, 0.24, 0.046, 0.326)
    const arm = joint(body, "Arm" + s, s * 0.289, 0.966, 0)
    arm.rotation.z = s * 0.13
    round(arm, coat, 0, -0.148, 0, 0.113, 0.098, 0.4)
    round(arm, 0xd77420, 0, -0.348, 0, 0.103, 0.103, 0.069)
    part(arm, boot, new T.IcosahedronGeometry(0.112, 1), 0, -0.437, -0.02)
  }
  round(body, coat, 0, 0.794, 0, 0.263, 0.316, 0.526)
  round(body, 0xcc661b, 0, 0.557, 0, 0.324, 0.334, 0.074)
  block(body, pack, 0, 0.822, 0.291, 0.447, 0.47, 0.214)
  block(body, 0xac6334, 0, 0.91, 0.373, 0.463, 0.19, 0.12)
  block(body, 0xe2aa54, 0, 0.842, 0.444, 0.071, 0.087, 0.027)
  round(body, 0x659087, 0, 1.103, 0.321, 0.107, 0.107, 0.6).rotation.z = Math.PI / 2
  for (const s of [-1, 1]) {
    round(body, boot, s * 0.174, 1.103, 0.321, 0.111, 0.111, 0.049).rotation.z = Math.PI / 2
    block(body, pack, s * 0.184, 0.887, -0.189, 0.055, 0.339, 0.061)
  }
  round(body, scarf, 0, 1.074, 0, 0.293, 0.285, 0.136)
  block(body, scarf, 0.237, 0.993, 0.293, 0.165, 0.36, 0.073).rotation.z = 0.3
  part(body, skin, new T.IcosahedronGeometry(0.316, 1), 0, 1.345, -0.025).scale.set(1, 0.95, 0.94)
  part(body, 0x623429, new T.IcosahedronGeometry(0.305, 1), 0, 1.348, 0.064).scale.set(1.01, 0.89, 0.89)
  round(body, scarf, 0, 1.112, 0.04, 0.319, 0.312, 0.09)
  for (const s of [-1, 1]) {
    part(body, dark, new T.SphereGeometry(0.033, 8, 6), s * 0.113, 1.322, -0.286).scale.y = 1.68
    block(body, boot, s * 0.244, 1.347, -0.105, 0.081, 0.154, 0.142)
  }
  round(body, 0xb83c25, 0, 1.548, 0.009, 0.217, 0.309, 0.202)
  round(body, 0xe75427, 0, 1.47, 0.006, 0.331, 0.343, 0.123)
  part(body, 0xffdb99, new T.IcosahedronGeometry(0.102, 1), 0, 1.676, 0.035)
  return root
}

export function animateExplorer(
  root: T.Object3D,
  time: number,
  distance: number,
  moving: boolean,
  grounded: boolean,
) {
  const body = root.getObjectByName("Body")!
  const wave = moving ? Math.sin(distance * 0.036) : 0
  body.position.y = grounded ? Math.abs(wave) * 0.061 + 0.011 * (1 + Math.sin(time * 3.5)) : 0.04
  body.rotation.y = wave * 0.09
  for (const s of [-1, 1]) {
    body.getObjectByName("Leg" + s)!.rotation.x = grounded ? wave * 0.68 * s : 0.45 * s
    body.getObjectByName("Arm" + s)!.rotation.x = grounded ? -wave * 0.55 * s : -0.8 * s
    body.getObjectByName("Arm" + s)!.rotation.z = s * (grounded ? 0.13 : 0.99)
  }
}
