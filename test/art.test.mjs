import assert from "node:assert/strict"
import test from "node:test"
import { Mesh, Raycaster, Vector3 } from "three"
import { createProp } from "unreal-engine-typescript"

const kinds = [
  "cottage",
  "tower",
  "pine",
  "tree",
  "fountain",
  "rock",
  "flowers",
  "lantern",
  "fence",
  "stall",
  "door",
  "bush",
]

test("each village prop is one flat-shaded, vertex-colored mesh suitable for export", () => {
  for (const kind of kinds) {
    for (const variant of [0, 1, 2, 3]) {
      const prop = createProp(kind, variant)
      assert.ok(prop instanceof Mesh)
      assert.equal(prop.children.length, 0)
      assert.ok(prop.material.vertexColors)
      const { position, color, normal } = prop.geometry.attributes
      assert.ok(position.count > 0 && position.count % 3 === 0, kind)
      assert.equal(position.count, color.count)
      assert.equal(position.count, normal.count)
      assert.ok(position.array.every(Number.isFinite), kind)
      assert.ok(
        color.array.every((x) => x >= 0 && x <= 1),
        kind,
      )
      const unit = new Vector3()
      for (let i = 0; i < normal.count; i += 3) {
        assert.ok(Math.abs(unit.fromBufferAttribute(normal, i).lengthSq() - 1) < 1e-5, kind)
      }
    }
  }
})

test("matching variants share geometry and have independent transforms", () => {
  const a = createProp("cottage"),
    b = createProp("cottage")
  assert.equal(a.geometry, b.geometry)
  a.position.set(3, 4, 5)
  assert.deepEqual(b.position.toArray(), [0, 0, 0])
  assert.notDeepEqual(
    a.geometry.attributes.color.array,
    createProp("cottage", 2).geometry.attributes.color.array,
  )
  assert.throws(() => createProp("constructor"), RangeError)
  assert.throws(() => createProp("pine", NaN), RangeError)
})

test("the hinged door fills a real opening that leads into a walkable cottage", () => {
  const cottage = createProp("cottage"),
    door = createProp("door")
  door.position.z = 2.41
  door.updateMatrixWorld()
  for (const x of [-0.56, 0, 0.56]) {
    for (const y of [0.24, 1.2, 2.12]) {
      const ray = new Raycaster(new Vector3(x, y, 3.5), new Vector3(0, 0, -1))
      const wall = ray.intersectObject(cottage)[0]
      assert.ok(wall?.point.z < -2, "the first solid surface inside is the back of the cottage")
      const panel = ray.intersectObject(door)[0]
      assert.ok(panel?.point.z > 2.4 && panel?.point.z < 2.7)
    }
  }
})
