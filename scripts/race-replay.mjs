import { mkdir, readFile, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { Vector3, Color, Matrix4, Object3D, Euler, Quaternion } from "three"
import { roadSection } from "../dist/circuit-surface.js"
import { createScenery } from "../dist/race-scenery.js"
import { validateBytes } from "gltf-validator"
import { Circuit, Race, createFormulaCar, setRoadPose } from "unreal-engine-typescript/racing"

// Prefer the local checkout so editing and rebuilding the motion library is enough.
const local = new URL("../../blender-typescript/dist/index.js", import.meta.url)
const blender = await import(existsSync(local) ? local : "blender-typescript")
const { bakeMotion, Scene, lookAt, rgb, writeGLB } = blender
if (!bakeMotion) throw new Error("Build a version of blender-typescript with bakeMotion first")

function demo() {
  const race = new Race(new Circuit("monaco"), { laps: 1, assist: true })
  race.input.throttle = 1
  const frames = []
  for (;;) {
    frames.push({
      time: race.time,
      cars: race.cars.map(({ distance, offset, yaw, suspension: { heave, pitch, roll } }) => ({
        distance,
        offset,
        yaw,
        heave,
        pitch,
        roll,
      })),
    })
    if (race.finished) break
    if (race.time >= 300) throw new Error("The sample race exceeded five minutes")
    race.step(8)
  }
  return { version: 1, layout: "monaco", color: 0xff2716, frames }
}

function check(data) {
  if (data?.version !== 1 || !["monaco", "monza"].includes(data.layout))
    throw new Error("Expected a version 1 Monaco or Monza recording")
  if (!Number.isInteger(data.color) || data.color < 0 || data.color > 0xffffff)
    throw new Error("Expected an RGB livery color")
  if (!Array.isArray(data.frames) || data.frames.length < 2) throw new Error("Record at least two frames")
  const count = data.frames[0]?.cars?.length
  if (![1, 10].includes(count)) throw new Error("Choose a one-car or ten-car recording")
  let last = -Infinity
  for (const frame of data.frames) {
    if (!Number.isFinite(frame?.time) || frame.time < 0 || frame.time <= last)
      throw new Error("Replay times must be increasing elapsed seconds")
    last = frame.time
    if (
      !Array.isArray(frame.cars) ||
      frame.cars.length !== count ||
      frame.cars.some(
        (c) =>
          !Number.isFinite(c?.distance) ||
          !Number.isFinite(c?.offset) ||
          !Number.isFinite(c?.yaw) ||
          [c.heave, c.pitch, c.roll].some((v) => v !== undefined && !Number.isFinite(v)),
      )
    )
      throw new Error("Each frame needs the same cars with finite road and suspension poses")
  }
  return count
}

// Use the driving centerline for both the racing surface and the car poses.
// In Blender coordinates X is right, Y is forward and Z is up.
function addTrack(scene, track) {
  const vertices = [],
    faces = [],
    materials = []
  for (const [name, hex] of Object.entries({
    Asphalt: "#383b43",
    Runoff: track.layout === "monaco" ? "#2b999c" : "#0c8a61",
    White: "#f9f6ea",
    Red: "#d13221",
    Rail: "#aeb6be",
    Tunnel: "#444854",
  }))
    scene.addMaterial(name, { color: rgb(hex), roughness: 0.86 })
  const vertex = (d, x, h) => {
    const p = track.sample(d, x)
    return [p.x, -p.z, p.y + h]
  }
  function ribbon(a, b, x1, x2, [z1, z2, z3, z4], material) {
    const j = vertices.length
    vertices.push(vertex(a, x1, z1), vertex(a, x2, z2), vertex(b, x2, z3), vertex(b, x1, z4))
    // Preserve the driving mesh diagonal on bank transitions and kerb ramps.
    faces.push([j, j + 1, j + 2], [j, j + 2, j + 3])
    materials.push(material, material)
  }
  const lane = track.halfWidth,
    rail = track.barrier
  for (let j = 0; j < track.sections; j++) {
    const { s, t, strips, tunnel } = roadSection(track, j)
    for (const { left, right, heights, surface } of strips) ribbon(s, t, left, right, heights, surface)
    for (const sign of [-1, 1]) {
      const x = sign * rail
      ribbon(s, t, x, x, [0, 0.87, 0.87, 0], j % 10 < 5 ? "Rail" : "White")
      ribbon(s, t, x, x + sign * 0.36, [0.87, 0.87, 0.87, 0.87], "Rail")
    }
    if (tunnel) {
      ribbon(s, t, -rail - 0.7, rail + 0.7, [5.8, 5.8, 5.8, 5.8], "Tunnel")
      ribbon(s, t, -rail, -rail, [0.87, 5.8, 5.8, 0.87], "Tunnel")
      if (j % 3 === 0) ribbon(s, s + 0.8, rail, rail, [0.87, 5.8, 5.8, 0.87], "Rail")
    }
  }
  for (let j = 0; j < 32; j++) {
    const x = lane * (j / 16 - 1),
      y = x + lane / 16
    for (let i = 0; i < 2; i++)
      ribbon(i * 0.35, (i + 1) * 0.35, x, y, [0.016, 0.016, 0.016, 0.016], (i + j) % 2 ? "Asphalt" : "White")
  }
  scene.addMesh(track.name, { vertices, faces, materials })
}

// Convert the already batched Three.js car once. A replay frame only adds poses.
// Preserve the material of each triangle and the hard edges between body panels.
function staticMesh(scene, root, smooth = true, stride = 1) {
  const mesh = { vertices: [], faces: [], materials: [], smooth }
  root.updateMatrixWorld(true)
  const point = new Vector3(),
    paint = new Color()
  root.traverseVisible((part) => {
    if (!part.isMesh) return
    const { geometry, material } = part
    const { position, color } = geometry.attributes
    // Collapse each static grove into a single replay mesh. Thin out the
    // instanced woodland so long circuits stay practical to import.
    const matrix = new Matrix4()
    for (let instance = 0; instance < (part.isInstancedMesh ? part.count : 1); instance += stride) {
      if (part.isInstancedMesh) {
        part.getMatrixAt(instance, matrix)
        matrix.premultiply(part.matrixWorld)
      } else matrix.copy(part.matrixWorld)
      const base = mesh.vertices.length
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(matrix)
        mesh.vertices.push([point.x, -point.z, point.y])
      }
      const index = (i) => (geometry.index ? geometry.index.getX(i) : i)
      const count = geometry.index?.count ?? position.count
      const roughness = material.roughness ?? 0.5,
        metallic = material.metalness ?? 0
      for (let i = 0; i < count; i += 3) {
        const a = index(i)
        if (color) paint.fromBufferAttribute(color, a)
        else if (material.color) paint.copy(material.color)
        else paint.setHex(0x287b98)
        paint.r = Math.min(1, paint.r)
        paint.g = Math.min(1, paint.g)
        paint.b = Math.min(1, paint.b)
        const key = `Paint-${paint.getHexString()}-${roughness}-${metallic}`
        if (!Object.hasOwn(scene.materials, key))
          scene.addMaterial(key, { color: paint.toArray(), roughness, metallic })
        mesh.faces.push([a + base, index(i + 1) + base, index(i + 2) + base])
        mesh.materials.push(key)
      }
    }
  })
  return mesh
}

function backdrop(scene, track, scenery) {
  const { root } = createScenery(track)
  if (!scenery) {
    const landmarks = new Set([
      "Meadows",
      "Royal park",
      "Esplanade",
      "Ligurian Sea",
      "Grand hotel",
      "Cape limestone",
      "Maritime Alps",
      "Regatta",
      "Embankments",
      "Retaining walls",
    ])
    root.traverse((part) => {
      if (part.isMesh && !landmarks.has(part.name)) part.visible = false
    })
  }
  scene.addMesh(root.name, staticMesh(scene, root, false, scenery ? 3 : 20))
  // The glTF background follows the host viewer. A low emissive horizon
  // provides a bright backdrop for the included chase camera in Blender.
  const vertices = [],
    faces = []
  const center = track.name === "Monaco" ? [300, 100] : [539, 370]
  for (let i = 0; i < 48; i++) {
    const angle = (2 * Math.PI * i) / 48
    const x = center[0] + 2450 * Math.cos(angle),
      y = center[1] + 2450 * Math.sin(angle)
    vertices.push([x, y, -150], [x, y, 970])
    const a = 2 * i,
      b = (a + 2) % 96
    faces.push([a, a + 1, b + 1, b])
  }
  const material = scene.addMaterial("Daylight", { color: [0, 0, 0], emission: [0.54, 0.82, 1] })
  scene.addMesh("Horizon", { vertices, faces }, { material })
}

const args = process.argv.slice(2)
const files = args.filter((arg) => arg !== "--scenery")
if (files.length > 1 || files[0]?.startsWith("--"))
  throw new Error("Usage: node scripts/race-replay.mjs [recording.json] [--scenery]")
const path = files[0]
const data = path ? JSON.parse(await readFile(path, "utf8")) : demo()
const count = check(data),
  track = new Circuit(data.layout)
const first = data.frames[0].time
const duration = data.frames.at(-1).time - first
const scene = new Scene({
  width: 1920,
  height: 1080,
  start: 0,
  end: Math.ceil(duration * 30 - 1e-8),
  fps: 30,
})
addTrack(scene, track)
backdrop(scene, track, args.includes("--scenery"))
const paints = [
  data.color,
  0x0564df,
  0xff9f00,
  0x12b099,
  0x9c53ef,
  0x122859,
  0xea326b,
  0x06bcec,
  0xdcdcdc,
  0xdddc07,
]
// Change basis from Three's Y-up world to Blender's Z-up frame before
// extracting XYZ Euler angles. Yaw then unwraps continuously in bakeMotion.
const pose = new Object3D(),
  orientation = new Quaternion(),
  rotation = new Euler()
function samplePose(time) {
  const { x, y, z } = pose.position
  const q = pose.quaternion
  orientation.set(q.x, -q.z, q.y, q.w)
  rotation.setFromQuaternion(orientation, "ZYX")
  return { time: time - first, position: [x, -z, y], pitch: rotation.x, roll: rotation.y, yaw: rotation.z }
}
for (let i = 0; i < count; i++) {
  const motion = [],
    ride = []
  for (const { time, cars } of data.frames) {
    const car = cars[i]
    setRoadPose(pose, track.sample(car.distance, car.offset), car.yaw, 0.009)
    motion.push(samplePose(time))
    pose.position.set(0, car.heave ?? 0, 0)
    pose.rotation.set(car.pitch ?? 0, 0, car.roll ?? 0, "XYZ")
    ride.push(samplePose(time))
  }
  const name = i === 0 ? "Player" : "Rival " + i
  const { root, body } = createFormulaCar(paints[i], i === 0 ? 27 : i, i === 0 ? "hero" : "rival")
  // Wheels follow the pavement. Suspension travel is local to the sprung body.
  body.removeFromParent()
  scene.addMesh(name, staticMesh(scene, root), { animation: bakeMotion(motion, scene) })
  scene.addMesh(name + " chassis", staticMesh(scene, body), {
    parent: name,
    animation: bakeMotion(ride, scene),
  })
}
const eye = [0, -7.4, 3.1]
scene.addCamera("Chase", {
  parent: "Player",
  location: eye,
  rotation: lookAt(eye, [0, 3, 0.68]),
  lens: 22,
  near: 0.05,
  far: 6000,
})
scene.addLight("Sun", { kind: "sun", rotation: [0.63, -0.39, 0.19], energy: 3.7 })
const bytes = writeGLB(scene)
const report = await validateBytes(bytes)
if (report.issues.numErrors || report.issues.numWarnings)
  throw new Error(JSON.stringify(report.issues.messages.slice(0, 5)))
await mkdir("build", { recursive: true })
await writeFile("build/replay.glb", bytes)
console.log(
  `${track.name} · ${duration.toFixed(2)} s · ${count} ${count === 1 ? "car" : "cars"} · ${data.frames.length} samples · ${report.info.totalTriangleCount} triangles · ${(bytes.length / 1e6).toFixed(2)} MB · build/replay.glb`,
)
