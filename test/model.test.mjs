import test from "node:test"
import assert from "node:assert/strict"
import { validateBytes } from "gltf-validator"
import { importModel } from "../dist/model.js"
import { createLevel, place, readLevel, saveLevel } from "../dist/level.js"

// A small independent GLB fixture. Positions and colors share a stride.
// The final index is followed by two bytes of binary chunk padding.
function fixture(edit = () => {}) {
  const doc = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: 54 }],
    bufferViews: [
      { buffer: 0, byteLength: 48, byteStride: 16, target: 34962 },
      { buffer: 0, byteOffset: 48, byteLength: 6, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, type: "VEC3", count: 3, min: [0, 0, 0], max: [2, 3, 0] },
      { bufferView: 0, byteOffset: 12, componentType: 5121, type: "VEC4", count: 3, normalized: true },
      { bufferView: 1, componentType: 5123, type: "SCALAR", count: 3 },
    ],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.5, 0.25, 1, 1] } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, indices: 2, material: 0 }] }],
    nodes: [
      { translation: [3, 4, 5], children: [1] },
      { mesh: 0, scale: [2, 3, 4] },
    ],
    scenes: [{ nodes: [0] }],
    scene: 0,
  }
  const data = new Uint8Array(56)
  const binary = new DataView(data.buffer)
  binary.setFloat32(16, 2, true)
  binary.setFloat32(36, 3, true)
  data.set([255, 0, 0, 255], 12)
  data.set([0, 255, 0, 255], 28)
  data.set([0, 0, 128, 255], 44)
  data.set([0, 0, 1, 0, 2, 0], 48)
  edit(doc, binary)
  const text = new TextEncoder().encode(JSON.stringify(doc))
  const padded = Math.ceil(text.length / 4) * 4
  const bytes = new Uint8Array(28 + padded + data.length)
  const view = new DataView(bytes.buffer)
  const write = (i, value) => view.setUint32(i, value, true)
  write(0, 0x46546c67)
  write(4, 2)
  write(8, bytes.byteLength)
  write(12, padded)
  write(16, 0x4e4f534a)
  bytes.set(text, 20)
  bytes.fill(32, 20 + text.length, 20 + padded)
  write(20 + padded, data.length)
  write(24 + padded, 0x004e4942)
  bytes.set(data, 28 + padded)
  return bytes
}

test("interleaved attributes, material tint and transformed bounds survive a level round trip", async () => {
  const bytes = fixture()
  const report = await validateBytes(bytes)
  assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages))
  const packed = new Uint8Array(bytes.length + 25)
  packed.set(bytes, 17)
  const m = importModel(packed.subarray(17, 17 + bytes.length))
  assert.deepEqual(m.positions, [-2, 0, 0, 2, 0, 0, -2, 9, 0])
  assert.deepEqual(m.indices, [0, 1, 2])
  assert.deepEqual(m.colors, [0.5, 0, 0, 0, 0.25, 0, 0, 0, 128 / 255])
  const level = createLevel()
  level.models.flag = m
  place(level, "model", { model: "flag", location: [100, 50, 5] })
  assert.deepEqual(readLevel(saveLevel(level)), level)
})

test("active scene honors matrix and quaternion transforms on repeated mesh instances", () => {
  const bytes = fixture((doc) => {
    doc.nodes[0].rotation = [0, 1, 0, 0]
    doc.nodes[0].children.push(2)
    doc.nodes.push({ mesh: 0, matrix: [-2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 12, 5, 4, 1] })
    doc.scenes.unshift({ nodes: [1] })
    doc.scene = 1
    const prim = doc.meshes[0].primitives[0]
    delete prim.indices
    delete prim.attributes.COLOR_0
    delete prim.material
  })
  const m = importModel(bytes)
  assert.deepEqual(m.positions, [6, 0, 2, 2, 0, 2, 6, 9, 2, -6, 5, -2, -2, 5, -2, -6, 14, -2])
  assert.deepEqual(m.indices, [0, 1, 2, 3, 5, 4])
  assert.deepEqual(m.colors, new Array(18).fill(1))
})

test("loading a primitive twice preserves separate material colors and remaps vertex indices", () => {
  const m = importModel(
    fixture((doc) => {
      const prim = doc.meshes[0].primitives[0]
      doc.meshes[0].primitives.push({ ...prim, material: 1 })
      doc.materials.push({ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } })
    }),
  )
  assert.deepEqual(m.indices, [0, 1, 2, 3, 4, 5])
  assert.deepEqual(m.colors.slice(9), [1, 0, 0, 0, 0, 0, 0, 0, 0])
})

test("malformed, external, unsupported and out-of-range GLB data fails during import", () => {
  assert.throws(() => importModel(new Uint8Array(0)), /GLB/)
  assert.throws(() => importModel(fixture().subarray(0, -1)), /header/)
  const rejects = (edit, re) => assert.throws(() => importModel(fixture(edit)), re)
  rejects((doc) => (doc.buffers[0].uri = "external.bin"), /self-contained/)
  rejects((doc) => (doc.images = [{ uri: "external.png" }]), /self-contained/)
  rejects((doc) => (doc.buffers[0].byteLength = 10), /buffer length/)
  rejects((doc) => (doc.accessors[0].count = 1000), /offset/)
  rejects((doc) => (doc.bufferViews[0].byteStride = 8), /stride/)
  rejects((doc) => (doc.accessors[0].sparse = {}), /dense/)
  rejects((doc) => (doc.accessors[1].count = 2), /color and position/)
  rejects((doc) => (doc.accessors[1].normalized = false), /color/)
  rejects((doc) => (doc.accessors[2].count = 2), /triangles/)
  rejects((doc, bin) => bin.setUint16(48, 8, true), /index exceeds/)
  rejects((doc, bin) => bin.setFloat32(0, NaN, true), /finite vertex/)
  rejects((doc) => doc.nodes[0].children.push(0), /node tree/)
  rejects((doc) => (doc.nodes[1].skin = 0), /skinned/)
  rejects((doc) => (doc.nodes[0].rotation = [0, 0, 0, 0]), /quaternion/)
  rejects((doc) => (doc.nodes[1].scale = [1, 100000, 1]), /100,000/)
  rejects((doc) => (doc.meshes[0].primitives[0].mode = 1), /triangle/)
  rejects((doc) => (doc.extensionsRequired = ["KHR_draco_mesh_compression"]), /core glTF/)
})
