import { Box3, Matrix4, Quaternion, Vector3 } from "three"
import type { Model } from "./level.js"

interface NodeDef {
  mesh?: number
  children?: number[]
  matrix?: number[]
  translation?: number[]
  rotation?: number[]
  scale?: number[]
  skin?: number
}
interface Primitive {
  mode?: number
  attributes: { POSITION: number; COLOR_0?: number }
  indices?: number
  material?: number
}
interface Document {
  asset: { version: string }
  extensionsRequired?: string[]
  buffers: { byteLength: number; uri?: string }[]
  images?: { uri?: string }[]
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[]
  accessors: {
    type: string
    bufferView: number
    byteOffset?: number
    count: number
    componentType: number
    normalized?: boolean
    sparse?: unknown
  }[]
  materials: { pbrMetallicRoughness?: { baseColorFactor?: number[] } }[]
  meshes: { primitives: Primitive[] }[]
  nodes: NodeDef[]
  scenes: { nodes: number[] }[]
  scene?: number
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error("GLB: " + message)
}

function offset(n: number) {
  return Number.isSafeInteger(n) && n >= 0
}

function get<T>(items: T[], i: number, kind: string): T {
  check(
    Array.isArray(items) && offset(i) && items[i] && typeof items[i] === "object",
    "invalid " + kind + " reference",
  )
  return items[i]
}

function values(a: number[], length: number) {
  check(
    Array.isArray(a) && a.length === length && a.every(Number.isFinite),
    "expected " + length + " finite values",
  )
  return a
}

function container(bytes: Uint8Array) {
  check(
    bytes.byteLength >= 28 && bytes.byteLength <= 64 * 1024 * 1024,
    "choose a binary glTF file up to 64 MiB",
  )
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (n: number) => view.getUint32(n, true)
  check(
    word(0) === 0x46546c67 && word(4) === 2 && word(8) === view.byteLength,
    "expected a GLB 2.0 header and matching length",
  )
  const jsonEnd = 20 + word(12)
  check(word(16) === 0x4e4f534a && jsonEnd % 4 === 0 && jsonEnd + 8 <= view.byteLength, "invalid JSON chunk")
  const start = jsonEnd + 8
  const length = word(jsonEnd)
  check(
    word(jsonEnd + 4) === 0x004e4942 && length % 4 === 0 && start + length === view.byteLength,
    "expected a single embedded binary chunk",
  )
  const doc: Document = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, jsonEnd)),
  )
  check(doc?.asset?.version === "2.0", "expected glTF 2.0")
  check(!doc.extensionsRequired?.length, "choose a mesh with core glTF attributes")
  const buffer = get(doc.buffers, 0, "buffer")
  check(
    doc.buffers.length === 1 &&
      buffer.uri === undefined &&
      (!doc.images || (Array.isArray(doc.images) && doc.images.every((image) => image?.uri === undefined))),
    "choose a self-contained model with embedded data",
  )
  check(
    offset(buffer.byteLength) && buffer.byteLength <= length && length - buffer.byteLength <= 3,
    "invalid buffer length",
  )
  return { doc, data: new DataView(bytes.buffer, bytes.byteOffset + start, buffer.byteLength) }
}

function attribute(doc: Document, data: DataView, id: number, kind: "position" | "index" | "color") {
  const a = get(doc.accessors, id, "accessor")
  const v = get(doc.bufferViews, a.bufferView, "buffer view")
  const start = v.byteOffset ?? 0
  check(
    v.buffer === 0 && offset(start) && offset(v.byteLength) && start + v.byteLength <= data.byteLength,
    "invalid buffer view",
  )
  check(a.sparse === undefined && offset(a.count) && a.count > 0, "choose dense, nonempty attributes")
  const type = a.componentType
  if (kind === "position")
    check(a.type === "VEC3" && type === 5126 && !a.normalized, "expected float positions")
  if (kind === "index")
    check(
      a.type === "SCALAR" && [5121, 5123, 5125].includes(type) && !a.normalized && v.byteStride === undefined,
      "expected unsigned indices",
    )
  if (kind === "color")
    check(
      ["VEC3", "VEC4"].includes(a.type) &&
        ((type === 5126 && !a.normalized) || ([5121, 5123].includes(type) && a.normalized === true)),
      "expected float or normalized vertex colors",
    )
  const width = a.type === "SCALAR" ? 1 : a.type === "VEC3" ? 3 : 4
  const size = type === 5121 ? 1 : type === 5123 ? 2 : 4
  const first = a.byteOffset ?? 0,
    stride = v.byteStride ?? width * size
  check(
    offset(first) &&
      first % size === 0 &&
      (start + first) % size === 0 &&
      offset(stride) &&
      stride >= size * width &&
      stride <= 252 &&
      (kind === "index" || (first % 4 === 0 && stride % 4 === 0)) &&
      first + (a.count - 1) * stride + size * width <= v.byteLength,
    "invalid " + kind + " offset, stride or count",
  )
  const read = (i: number, k = 0) => {
    const pos = start + first + stride * i + k * size
    if (type === 5126) return data.getFloat32(pos, true)
    if (type === 5125) return data.getUint32(pos, true)
    const raw = type === 5123 ? data.getUint16(pos, true) : data.getUint8(pos)
    return a.normalized ? raw / (type === 5123 ? 65535 : 255) : raw
  }
  return { count: a.count, read }
}

function localMatrix(n: NodeDef) {
  if (n.matrix !== undefined) {
    const m = values(n.matrix, 16)
    check(
      !n.rotation && !n.translation && !n.scale && m[3] === 0 && m[7] === 0 && m[11] === 0 && m[15] === 1,
      "expected one affine node transform",
    )
    return new Matrix4().fromArray(m)
  }
  const q = new Quaternion().fromArray(values(n.rotation ?? [0, 0, 0, 1], 4))
  check(Math.abs(q.length() - 1) < 1e-3, "expected a unit rotation quaternion")
  return new Matrix4().compose(
    new Vector3().fromArray(values(n.translation ?? [0, 0, 0], 3)),
    q.normalize(),
    new Vector3().fromArray(values(n.scale ?? [1, 1, 1], 3)),
  )
}

/** Flatten the active GLB scene at its authored pose, with a centered base pivot in Y-up meters. */
export function importModel(bytes: Uint8Array): Model {
  const { doc, data } = container(bytes)
  const model: Model = { positions: [], indices: [], colors: [] }
  const { positions, indices, colors } = model
  const bounds = new Box3()
  const p = new Vector3()

  function append(prim: Primitive, transform: Matrix4) {
    check(prim?.attributes && (prim.mode ?? 4) === 4, "choose triangle primitives")
    const points = attribute(doc, data, prim.attributes.POSITION, "position")
    const index = prim.indices === undefined ? null : attribute(doc, data, prim.indices, "index")
    const count = index?.count ?? points.count
    check(count % 3 === 0 && indices.length + count <= 1500000, "use up to 500,000 complete triangles")
    const color =
      prim.attributes.COLOR_0 === undefined ? null : attribute(doc, data, prim.attributes.COLOR_0, "color")
    check(!color || color.count === points.count, "match vertex color and position counts")
    const material = prim.material === undefined ? undefined : get(doc.materials, prim.material, "material")
    const factor = values(material?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1], 4)
    check(
      factor.every((c) => c >= 0 && c <= 1),
      "expected base color components in [0, 1]",
    )
    // Read only referenced vertices. Orphaned vertices do not move the pivot.
    const remap = new Map<number, number>()
    for (let i = 0; i < count; i++) {
      const source = index ? index.read(i) : i
      check(source < points.count, "triangle index exceeds position count")
      let dest = remap.get(source)
      if (dest === undefined) {
        dest = positions.length / 3
        remap.set(source, dest)
        p.set(points.read(source), points.read(source, 1), points.read(source, 2)).applyMatrix4(transform)
        check(
          Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z),
          "expected finite vertex positions",
        )
        bounds.expandByPoint(p)
        positions.push(p.x, p.y, p.z)
        for (let k = 0; k < 3; k++) {
          const channel = color ? color.read(source, k) : 1
          check(channel >= 0 && channel <= 1, "expected vertex color components in [0, 1]")
          colors.push(channel * factor[k])
        }
      }
      indices.push(dest)
    }
    if (transform.determinant() < 0) {
      for (let i = indices.length - count; i < indices.length; i += 3) {
        const b = indices[i + 1]
        indices[i + 1] = indices[i + 2]
        indices[i + 2] = b
      }
    }
  }

  const visited = new Set<number>()
  function visit(id: number, parent: Matrix4, depth: number) {
    check(!visited.has(id) && depth <= 256, "use a node tree up to 256 levels deep")
    visited.add(id)
    const node = get(doc.nodes, id, "node")
    check(node.skin === undefined, "export skinned meshes in a static pose")
    const transform = localMatrix(node).premultiply(parent)
    if (node.mesh !== undefined) {
      const mesh = get(doc.meshes, node.mesh, "mesh")
      check(Array.isArray(mesh.primitives) && mesh.primitives.length > 0, "expected mesh primitives")
      for (const prim of mesh.primitives) append(prim, transform)
    }
    check(node.children === undefined || Array.isArray(node.children), "invalid child list")
    for (const child of node.children ?? []) visit(child, transform, depth + 1)
  }
  const scene = get(doc.scenes, doc.scene ?? 0, "scene")
  check(Array.isArray(scene.nodes), "expected scene roots")
  for (const root of scene.nodes) visit(root, new Matrix4(), 1)
  check(positions.length >= 9, "choose a scene with triangles")
  const pivot = bounds.getCenter(new Vector3())
  pivot.y = bounds.min.y
  for (let i = 0; i < positions.length; i += 3) {
    p.fromArray(positions, i).sub(pivot)
    check(
      Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 100000,
      "use coordinates within 100,000 m of the pivot",
    )
    p.toArray(positions, i)
  }
  return model
}
