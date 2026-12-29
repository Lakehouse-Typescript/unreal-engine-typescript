import test from "node:test"
import assert from "node:assert/strict"
import { Box3, Vector3 } from "three"
import { createFormulaCar } from "unreal-engine-typescript/racing"

test("both car models use road-scale geometry, bounded draw calls and independent wheel motion", () => {
  for (const detail of ["hero", "rival"]) {
    const { root, update } = createFormulaCar(0xff3220, 27, detail)
    let draws = 0
    const bounds = new Box3().setFromObject(root),
      size = bounds.getSize(new Vector3())
    assert.ok(Math.abs(bounds.min.y) < 1e-5)
    assert.ok(Math.abs(size.x - 2) < 0.02 && Math.abs(size.y - 1.02) < 0.02 && Math.abs(size.z - 5.45) < 0.06)
    root.traverse((mesh) => {
      if (!mesh.isMesh) return
      draws++
      const { position, normal } = mesh.geometry.attributes
      assert.ok(position.array.every(Number.isFinite))
      const n = new Vector3()
      for (let j = 0; j < normal.count; j++)
        assert.ok(Math.abs(n.fromBufferAttribute(normal, j).lengthSq() - 1) < 0.001)
    })
    assert.ok(draws <= (detail === "hero" ? 30 : 9))
    const lamp = root.getObjectByName("Tail light").material.color
    const idle = lamp.clone()
    update(2, 0.1, true, true)
    assert.ok(lamp.r > idle.r && root.getObjectByName("ERS indicator").visible)
    for (const side of ["Left", "Right"]) {
      const front = root.getObjectByName("Front" + side),
        rear = root.getObjectByName("Rear" + side)
      assert.equal(front.rotation.y, -0.1)
      assert.equal(rear.rotation.y, 0)
      assert.equal(front.children[0].rotation.x, -2)
      assert.equal(rear.children[0].rotation.x, -2)
    }
    update(0, 0, false, false)
    assert.ok(lamp.equals(idle) && !root.getObjectByName("ERS indicator").visible)
  }
})
