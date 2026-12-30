import {
  BackSide,
  Color,
  DoubleSide,
  Matrix3,
  Matrix4,
  Quaternion,
  Vector3,
  type DirectionalLight,
  type InstancedMesh,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three"
import { importScript, readme, verifyScript } from "./interchange-python.js"

/** The visible meshes below each root become one independently editable actor. */
export interface ExportActor {
  id: string
  name: string
  object: Object3D
}

const encode = (s: string) => new TextEncoder().encode(s)
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const rgb = (c: Color) => c.toArray().map(clamp)

function materialData(m: MeshStandardMaterial, tint: Color) {
  const color = (m.color ?? new Color()).clone().multiply(tint)
  return {
    pbrMetallicRoughness: {
      baseColorFactor: [...rgb(color), clamp(m.opacity)],
      metallicFactor: clamp(m.metalness ?? 0),
      roughnessFactor: clamp(m.roughness ?? 1),
    },
    emissiveFactor: m.emissive ? rgb(m.emissive.clone().multiplyScalar(m.emissiveIntensity)) : undefined,
    doubleSided: m.side === DoubleSide,
    alphaMode: m.transparent ? "BLEND" : m.alphaTest > 0 ? "MASK" : "OPAQUE",
    alphaCutoff: !m.transparent && m.alphaTest > 0 ? m.alphaTest : undefined,
  }
}

type Primitive = {
  material: ReturnType<typeof materialData>
  materialKey: string
  positions: number[]
  normals: number[]
  colors: number[]
  indices: number[]
}

function extract(root: Object3D) {
  const batches = new Map<string, Primitive>()
  function append(mesh: Mesh, matrix: Matrix4, tint: Color) {
    const g = mesh.geometry
    const pos = g.getAttribute("position")
    if (!pos || pos.count === 0) return
    const index = g.getIndex()
    let normal = g.getAttribute("normal")
    if (!normal) {
      const copy = g.clone()
      copy.computeVertexNormals()
      normal = copy.getAttribute("normal")
    }
    const max = index?.count ?? pos.count
    const normalMatrix = new Matrix3().getNormalMatrix(matrix)
    const mirrored = matrix.determinant() < 0
    const groups = Array.isArray(mesh.material) ? g.groups : [{ start: 0, count: max, materialIndex: 0 }]
    const p = new Vector3(),
      n = new Vector3()
    for (const group of groups) {
      const m = (
        Array.isArray(mesh.material) ? mesh.material[group.materialIndex ?? 0] : mesh.material
      ) as MeshStandardMaterial
      if (!m?.visible) continue
      const start = Math.max(0, group.start, g.drawRange.start)
      const end = Math.min(max, group.start + group.count, g.drawRange.start + g.drawRange.count)
      if (end - start < 3) continue
      const color = m.vertexColors ? g.getAttribute("color") : undefined
      const material = materialData(m, tint)
      const key = JSON.stringify([material, !!color])
      let batch = batches.get(key)
      if (!batch) {
        batch = { material, materialKey: key, positions: [], normals: [], colors: [], indices: [] }
        batches.set(key, batch)
      }
      const { positions, normals, colors, indices } = batch
      const reverse = mirrored !== (m.side === BackSide)
      const remap = index ? new Map<number, number>() : undefined
      function vertex(i: number) {
        const original = index ? index.getX(i) : i
        if (!(original >= 0 && original < pos.count)) throw new Error("Invalid triangle index")
        const cached = remap?.get(original)
        if (cached !== undefined) return cached
        const value = positions.length / 3
        remap?.set(original, value)
        mesh.getVertexPosition(original, p).applyMatrix4(matrix)
        n.fromBufferAttribute(normal, original).applyNormalMatrix(normalMatrix)
        if (n.lengthSq() === 0) n.set(0, 1, 0)
        if (m.side === BackSide) n.negate()
        positions.push(p.x, p.y, p.z)
        normals.push(n.x, n.y, n.z)
        if (color) {
          colors.push(
            clamp(color.getX(original)),
            clamp(color.getY(original)),
            clamp(color.getZ(original)),
            color.itemSize > 3 ? clamp(color.getW(original)) : 1,
          )
        }
        return value
      }
      for (let i = start; i + 2 < end; i += 3) {
        indices.push(vertex(i), vertex(i + (reverse ? 2 : 1)), vertex(i + (reverse ? 1 : 2)))
      }
    }
  }
  function visit(node: Object3D, matrix: Matrix4) {
    if (!node.visible || node.userData.excludeFromExport) return
    const mesh = node as InstancedMesh
    if (mesh.isInstancedMesh) {
      const local = new Matrix4()
      for (let i = 0; i < mesh.count; i++) {
        const tint = new Color()
        if (mesh.instanceColor) mesh.getColorAt(i, tint)
        mesh.getMatrixAt(i, local)
        append(mesh, new Matrix4().multiplyMatrices(matrix, local), tint)
      }
    } else if (mesh.isMesh) append(mesh, matrix, new Color())
    for (const child of node.children) visit(child, new Matrix4().multiplyMatrices(matrix, child.matrix))
  }
  // Accumulate from the actor pivot. Inverting the world transform would add
  // roundoff to identical instances and prevent sharing a single mesh asset.
  visit(root, new Matrix4())
  return [...batches.values()]
}

// Compare the resolved values, including child transforms and per-instance colors.
// Reusing one mesh object alone says little about the pose exported at each pivot.
function sameParts(a: Primitive[], b: Primitive[]) {
  function same(x: number[], y: number[]) {
    if (x.length !== y.length) return false
    for (let i = 0; i < x.length; i++) if (!Object.is(x[i], y[i])) return false
    return true
  }
  return (
    a.length === b.length &&
    a.every(
      (part, i) =>
        part.materialKey === b[i].materialKey &&
        same(part.positions, b[i].positions) &&
        same(part.normals, b[i].normals) &&
        same(part.colors, b[i].colors) &&
        same(part.indices, b[i].indices),
    )
  )
}

type Fields = Record<string, unknown>
class Glb {
  private nodes: Fields[] = []
  private meshes: Fields[] = []
  private materials: Fields[] = []
  private lights: Fields[] = []
  private accessors: Fields[] = []
  private views: Fields[] = []
  private blocks: Uint8Array[] = []
  private size = 0

  private accessor(
    data: number[],
    semantic: "POSITION" | "NORMAL" | "COLOR_0" | "indices",
    forEditor: boolean,
  ) {
    const width = semantic === "indices" ? 1 : semantic === "COLOR_0" ? 4 : 3
    const bytes = new Uint8Array(4 * data.length)
    const view = new DataView(bytes.buffer)
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < data.length; i++) {
      let v = data[i]
      // Interchange swaps Y and Z on static mesh import. Pre-rotate local
      // vertices (-z, y, x) to align the pivot with Unreal's forward axis.
      if (forEditor && width === 3) {
        if (i % 3 === 0) v = -data[i + 2]
        if (i % 3 === 2) v = data[i - 2]
      }
      if (width === 1) view.setUint32(i * 4, v, true)
      else {
        v = Math.fround(v)
        if (!Number.isFinite(v)) throw new Error("Expected finite mesh attributes")
        view.setFloat32(i * 4, v, true)
        if (semantic === "POSITION") {
          min[i % 3] = Math.min(min[i % 3], v)
          max[i % 3] = Math.max(max[i % 3], v)
        }
      }
    }
    const bufferView =
      this.views.push({
        buffer: 0,
        byteOffset: this.size,
        byteLength: bytes.length,
        target: width === 1 ? 34963 : 34962,
      }) - 1
    this.blocks.push(bytes)
    this.size += bytes.length
    return (
      this.accessors.push({
        bufferView,
        componentType: width === 1 ? 5125 : 5126,
        count: data.length / width,
        type: width === 1 ? "SCALAR" : "VEC" + width,
        ...(semantic === "POSITION" ? { min, max } : {}),
      }) - 1
    )
  }

  mesh(parts: Primitive[], forEditor = false) {
    const primitives = parts.map(({ positions, normals, colors, indices, material }) => ({
      attributes: {
        POSITION: this.accessor(positions, "POSITION", forEditor),
        NORMAL: this.accessor(normals, "NORMAL", forEditor),
        COLOR_0: colors.length ? this.accessor(colors, "COLOR_0", forEditor) : undefined,
      },
      // New vertices are stored in first-use order. A unique vertex
      // for each corner already forms a glTF triangle list.
      indices:
        indices.length * 3 === positions.length ? undefined : this.accessor(indices, "indices", forEditor),
      material: this.materials.push(material) - 1,
    }))
    return this.meshes.push({ primitives }) - 1
  }

  node(props: Fields) {
    this.nodes.push(props)
  }

  light(props: Fields, light: Fields) {
    this.node({ ...props, extensions: { KHR_lights_punctual: { light: this.lights.push(light) - 1 } } })
  }

  finish() {
    const json = encode(
      JSON.stringify(
        {
          asset: { version: "2.0", generator: "unreal-engine-typescript" },
          scene: 0,
          scenes: [this.nodes.length ? { nodes: this.nodes.map((_, i) => i) } : {}],
          nodes: this.nodes.length ? this.nodes : undefined,
          ...(this.lights.length && {
            extensionsUsed: ["KHR_lights_punctual"],
            extensions: { KHR_lights_punctual: { lights: this.lights } },
          }),
          ...(this.size && {
            meshes: this.meshes,
            materials: this.materials,
            accessors: this.accessors,
            bufferViews: this.views,
            buffers: [{ byteLength: this.size }],
          }),
        },
        (_, value) => {
          if (typeof value === "number" && !Number.isFinite(value))
            throw new Error("Expected finite scene values")
          return value
        },
      ),
    )
    const padded = Math.ceil(json.length / 4) * 4
    const out = new Uint8Array(20 + padded + (this.size ? 8 + this.size : 0))
    const view = new DataView(out.buffer)
    const put = (at: number, value: number) => view.setUint32(at, value, true)
    put(0, 0x46546c67)
    put(4, 2)
    put(8, out.byteLength)
    put(12, padded)
    put(16, 0x4e4f534a)
    out.set(json, 20)
    out.fill(32, 20 + json.length, 20 + padded)
    if (this.size) {
      put(20 + padded, this.size)
      put(24 + padded, 0x004e4942)
      let offset = 28 + padded
      for (const block of this.blocks) {
        out.set(block, offset)
        offset += block.length
      }
    }
    return out
  }
}

// Two independent 32-bit accumulators keep names short and paths portable.
// The caller also compares bytes before using an existing mesh.
function meshKey(bytes: Uint8Array) {
  let a = 2166136261,
    b = 5381
  for (const value of bytes) {
    a = Math.imul(a ^ value, 16777619)
    b = Math.imul(b, 33) ^ value
  }
  return "SM_" + [a, b].map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("")
}

function build(actors: Iterable<ExportActor>, files?: Record<string, Uint8Array>) {
  const scene = new Glb()
  const manifest: Fields[] = []
  const ids = new Set<string>()
  const meshes = new Map<string, number>()
  // Only retain the previous actor's source arrays for runs of repeated objects.
  let previous: { parts: Primitive[]; mesh: number; asset?: string } | undefined
  for (const { id, name, object } of actors) {
    if (typeof name !== "string" || !name.trim()) throw new Error("Each actor needs a name")
    if (typeof id !== "string" || !id.trim() || ids.has(id))
      throw new Error("Each actor needs a unique nonempty ID")
    ids.add(id)
    if (!object.visible || object.userData.excludeFromExport) continue
    object.updateWorldMatrix(true, true)
    const p = new Vector3(),
      q = new Quaternion(),
      s = new Vector3()
    object.matrixWorld.decompose(p, q, s)
    const composed = new Matrix4().compose(p, q, s)
    if (
      composed.elements.some(
        (value, i) =>
          !Number.isFinite(value) ||
          Math.abs(value - object.matrixWorld.elements[i]) > 1e-6 * Math.max(1, Math.abs(value)),
      )
    ) {
      throw new Error("Expected finite transforms with nonzero scale and no shear for " + id)
    }
    const sun = object as DirectionalLight
    if (sun.isDirectionalLight) {
      const direction = sun.target.getWorldPosition(new Vector3()).sub(p).normalize()
      if (!direction.lengthSq()) throw new Error("Give the directional light a distinct target")
      q.setFromUnitVectors(new Vector3(0, 0, -1), direction)
      s.setScalar(1)
    }
    const node = { name, extras: { id }, translation: p.toArray(), rotation: q.toArray(), scale: s.toArray() }
    const transform = {
      id,
      name,
      location: [-p.z * 100, p.x * 100, p.y * 100],
      // Reflection changes the sign of the quaternion's vector part.
      rotation: [q.z, -q.x, -q.y, q.w],
      scale: [s.z, s.x, s.y],
    }
    if (sun.isDirectionalLight) {
      const light = { type: "directional", color: rgb(sun.color), intensity: Math.max(0, sun.intensity) }
      scene.light(node, light)
      manifest.push({ ...transform, ...light })
      continue
    }
    const parts = extract(object)
    if (!parts.length) continue
    let mesh: number, asset: string | undefined
    if (previous && sameParts(previous.parts, parts)) {
      mesh = previous.mesh
      asset = previous.asset
    } else if (files) {
      const model = new Glb()
      model.node({ mesh: model.mesh(parts, true) })
      const bytes = model.finish()
      const key = meshKey(bytes)
      const path = "meshes/" + key + ".glb"
      const old = files[path]
      if (old && (old.length !== bytes.length || old.some((value, i) => value !== bytes[i]))) {
        throw new Error("Mesh name conflict for " + key)
      }
      files[path] = bytes
      mesh = meshes.get(key) ?? scene.mesh(parts)
      meshes.set(key, mesh)
      asset = key
    } else mesh = scene.mesh(parts)
    previous = { parts, mesh, asset }
    if (files) manifest.push({ ...transform, type: "static", mesh: asset })
    scene.node({ ...node, mesh })
  }
  return { glb: scene.finish(), manifest }
}

/** A binary glTF 2.0 snapshot, in the original Three.js meter coordinates. */
export function writeGLB(actors: Iterable<ExportActor>): Uint8Array {
  return build(actors).glb
}

/** All paths are relative. Save the tree together or zip it before transferring. */
export function unrealBundle(actors: Iterable<ExportActor>, name = "Level"): Record<string, Uint8Array> {
  if (!name.trim()) throw new Error("Provide a nonempty level name")
  const files: Record<string, Uint8Array> = {}
  const { glb, manifest } = build(actors, files)
  files["scene.glb"] = glb
  files["manifest.json"] = encode(JSON.stringify({ version: 1, name, actors: manifest }, null, 2) + "\n")
  files["import_level.py"] = encode(importScript)
  files["verify_level.py"] = encode(verifyScript)
  files["README.txt"] = encode(readme)
  return files
}
