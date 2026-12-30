import { test } from "node:test"
import assert from "node:assert/strict"
import { validateBytes } from "gltf-validator"
import {
  BackSide,
  Box3,
  BoxGeometry,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { unrealBundle, writeGLB } from "../dist/interchange.js"

function actor(object, id = "item") {
  return { id, name: "Pine " + id, object }
}
const manifest = (files) => JSON.parse(new TextDecoder().decode(files["manifest.json"]))
const read = async (bytes) => {
  const { issues } = await validateBytes(bytes, { maxIssues: 5 })
  assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages))
  return (await new GLTFLoader().parseAsync(bytes.buffer, "")).scene
}
const close = (a, b) => assert.ok(a.distanceTo(b) < 1e-5, a.toArray() + " vs. " + b.toArray())
const unreal = (v) => new Vector3(-v.z, v.x, v.y).multiplyScalar(100)

test("GLB round trip preserves actor IDs, hierarchy transforms, color and visibility", async () => {
  const root = new Group()
  root.position.set(2, 3, -5)
  root.rotation.y = -Math.PI / 2
  const group = new Group()
  group.rotation.x = Math.PI / 8
  root.add(group)
  const geom = new BufferGeometry()
  geom.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  geom.setAttribute("color", new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3))
  const mesh = new Mesh(
    geom,
    new MeshStandardMaterial({ vertexColors: true, color: 0x5786aa, roughness: 0.7 }),
  )
  group.add(mesh)
  mesh.position.set(1, 2, 3)
  mesh.scale.set(1, 2, 1)
  const excluded = mesh.clone()
  excluded.userData.excludeFromExport = true
  group.add(excluded)
  const hidden = mesh.clone()
  hidden.visible = false
  group.add(hidden)
  const model = (await read(writeGLB([actor(root)]))).children[0]
  assert.equal(model.userData.id, "item")
  assert.equal(model.geometry.getAttribute("position").count, 3)
  const actual = new Vector3().fromBufferAttribute(model.geometry.getAttribute("position"), 2)
  close(model.localToWorld(actual), mesh.localToWorld(new Vector3(0, 1, 0)))
  assert.equal(model.geometry.getAttribute("color").getY(1), 1)
  assert.equal(model.material.color.getHex(), 0x5786aa)
  assert.equal(model.material.roughness, 0.7)
  assert.ok(model.geometry.hasAttribute("normal"))
  assert.equal(geom.hasAttribute("normal"), false)
})

test("repeated actors share a pivot-local mesh, with centimeter placement and UE yaw", async () => {
  const box = new Mesh(new BoxGeometry(1, 2, 3), new MeshStandardMaterial())
  box.position.set(2, 3, -5)
  box.rotation.y = -Math.PI / 2
  const other = box.clone()
  other.position.y = -2
  other.rotation.set(0.72, -0.43, 1.27)
  other.scale.set(2, 3, 4)
  const actors = [actor(box), actor(other, "second")]
  const bundle = unrealBundle(actors, "Mountain hut")
  assert.deepEqual(bundle, unrealBundle(actors.values(), "Mountain hut"))
  const data = manifest(bundle)
  assert.equal(data.name, "Mountain hut")
  const [a, b] = data.actors
  assert.deepEqual(a.location, [500, 200, 300])
  assert.equal(a.mesh, b.mesh)
  const yaw = new Quaternion(...a.rotation)
  close(new Vector3(1, 0, 0).applyQuaternion(yaw), new Vector3(0, 1, 0))
  assert.equal(Object.keys(bundle).filter((k) => k.startsWith("meshes/")).length, 1)
  const scene = await read(bundle["scene.glb"])
  assert.equal(scene.children.length, 2)
  assert.equal(scene.children[0].geometry, scene.children[1].geometry)
  const local = (await read(bundle["meshes/" + b.mesh + ".glb"])).children[0]
  const modelVertex = new Vector3().fromBufferAttribute(local.geometry.getAttribute("position"), 0)
  const worldVertex = new Vector3().fromBufferAttribute(
    scene.children[1].geometry.getAttribute("position"),
    0,
  )
  // Interchange changes Y-up meters to Z-up centimeters before actor placement.
  const ue = new Vector3(modelVertex.x, modelVertex.z, modelVertex.y)
    .multiplyScalar(100)
    .multiply(new Vector3(...b.scale))
    .applyQuaternion(new Quaternion(...b.rotation))
    .add(new Vector3(...b.location))
  close(ue, unreal(other.localToWorld(worldVertex)))
  box.material.color.set(0xff0000)
  assert.notEqual(manifest(unrealBundle([actor(box)])).actors[0].mesh, a.mesh)
})

test("a targeted sun points along glTF -Z and Unreal +X", async () => {
  const sun = new DirectionalLight(0xffca90, 3.7)
  sun.position.set(1, 2, 3)
  sun.target.position.set(8, 0, 1)
  const bundle = unrealBundle([actor(sun, "sun")])
  const scene = await read(bundle["scene.glb"])
  const dir = sun.target.position.clone().sub(sun.position).normalize()
  const imported = scene.children[0]
  close(new Vector3(0, 0, -1).applyQuaternion(imported.quaternion), dir)
  const [entry] = manifest(bundle).actors
  close(new Vector3(1, 0, 0).applyQuaternion(new Quaternion(...entry.rotation)), unreal(dir).normalize())
  assert.equal(entry.intensity, sun.intensity)
  assert.deepEqual(entry.color, sun.color.toArray())
})

test("instance matrices and per-instance colors survive material grouping", async () => {
  const copies = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), 2)
  copies.setMatrixAt(0, new Matrix4().makeTranslation(2, 0, 1))
  copies.setMatrixAt(1, new Matrix4().makeTranslation(-3, 0, 1))
  copies.setColorAt(0, new Color(0xff0000))
  copies.setColorAt(1, new Color(0x00ff00))
  const exported = await read(writeGLB([actor(copies)]))
  const box = new Box3().setFromObject(exported)
  close(box.min, new Vector3(-3.5, -0.5, 0.5))
  close(box.max, new Vector3(2.5, 0.5, 1.5))
  assert.deepEqual(
    exported.children[0].children.map((m) => m.material.color.getHex()),
    [0xff0000, 0x00ff00],
  )
})

test("negative child scale, rear faces and material groups keep correct normals", async () => {
  const root = new Group()
  const mats = Array.from(
    { length: 6 },
    (_, i) => new MeshStandardMaterial({ color: 0x112200 + i, side: i === 0 ? BackSide : 0 }),
  )
  const mirror = new Mesh(new BoxGeometry(), mats)
  mirror.scale.x = -1
  root.add(mirror)
  const scene = await read(writeGLB([actor(root)]))
  assert.equal(scene.children[0].children.length, 6)
  for (const child of scene.children[0].children) {
    const g = child.geometry
    const [a, b, c] = [0, 1, 2].map((i) =>
      new Vector3().fromBufferAttribute(g.attributes.position, g.index.getX(i)),
    )
    const faceNormal = b.sub(a).cross(c.sub(a)).normalize()
    close(faceNormal, new Vector3().fromBufferAttribute(g.attributes.normal, 0))
  }
})
test("empty scenes are valid and invalid exports fail with context", async () => {
  assert.equal((await read(writeGLB([]))).children.length, 0)
  const m = new Mesh(new BoxGeometry())
  assert.throws(() => unrealBundle([actor(m), actor(m)]), /unique/)
  assert.throws(() => writeGLB([actor(m, "")]), /nonempty/)
  m.position.set(0, NaN, 0)
  assert.throws(() => writeGLB([actor(m)]), /finite/)
  m.position.set(0, 0, 0)
  m.scale.setScalar(0)
  assert.throws(() => writeGLB([actor(m)]), /nonzero/)
  m.scale.setScalar(1)
  m.geometry.attributes.position.setX(0, Infinity)
  assert.throws(() => writeGLB([actor(m)]), /finite/)
})

test("the generated Python sync preserves hand edits on repeated imports with an offline editor double", async (t) => {
  const { spawnSync } = await import("node:child_process")
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const { join, dirname } = await import("node:path")
  const { fileURLToPath } = await import("node:url")
  const folder = await mkdtemp(join(tmpdir(), "unreal-ts-"))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const box = new Mesh(new BoxGeometry())
  const bundle = unrealBundle([actor(box), actor(box.clone(), "copy"), actor(new DirectionalLight(), "sun")])
  for (const [path, bytes] of Object.entries(bundle)) {
    const output = join(folder, path)
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, bytes)
  }
  const script = fileURLToPath(new URL("./interchange-import.py", import.meta.url))
  const result = spawnSync("python3", [script, folder], { encoding: "utf8" })
  if (result.error?.code === "ENOENT") return t.skip("Python 3 is optional")
  assert.equal(result.status, 0, result.stderr)
})

test("repeated GLB props reuse geometry while material and descendant edits get distinct meshes", async () => {
  function* crates() {
    const group = new Group()
    const cube = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
    group.add(cube)
    yield actor(group, "one")
    group.position.x = 3
    yield actor(group, "two")
    cube.material.color.set(0xff0000)
    yield actor(group, "red")
    cube.position.y = 2
    yield actor(group, "raised")
    const attr = cube.geometry.attributes.normal
    attr.setXYZ(0, 0, 0, 1)
    yield actor(group, "changed")
  }
  const bundle = unrealBundle(crates())
  for (const bytes of [writeGLB(crates()), bundle["scene.glb"]]) {
    const scene = await read(bytes)
    const [a, b, red, raised, changed] = scene.children
    assert.equal(scene.children.length, 5)
    assert.equal(a.geometry, b.geometry)
    assert.equal(b.position.x, 3)
    assert.equal(b.material.color.getHex(), 0xffffff)
    assert.equal(red.material.color.getHex(), 0xff0000)
    assert.equal(raised.geometry.attributes.position.getY(0) - red.geometry.attributes.position.getY(0), 2)
    assert.equal(raised.geometry.attributes.normal.getZ(0), 0)
    assert.equal(changed.geometry.attributes.normal.getZ(0), 1)
  }
  const names = manifest(bundle).actors.map((a) => a.mesh)
  assert.equal(new Set(names).size, 4)
  assert.equal(names[0], names[1])
})
