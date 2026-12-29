import assert from "node:assert/strict"
import test from "node:test"
import { Color, Object3D, Vector3 } from "three"
import { DampedSpring, Suspension, VehicleDynamics } from "unreal-engine-typescript/runtime"
import { DaylightSky, LevelScene, createLevel } from "unreal-engine-typescript"
import { Circuit, createFormulaCar, setRoadPose } from "unreal-engine-typescript/racing"

function near(a, b, eps = 1e-9) {
  assert.ok(Math.abs(a - b) < eps, a + " vs " + b)
}

test("spring motion is independent of frame subdivision for a constant target", () => {
  for (const ratio of [0, 0.2, 0.97, 1, 1.22, 4]) {
    const one = new DampedSpring(3.4, ratio)
    const many = new DampedSpring(3.4, ratio)
    one.reset(3)
    many.reset(3)
    one.step(0.25, -2)
    for (let i = 0; i < 30; i++) many.step(1 / 120, -2)
    near(one.value, many.value)
    near(one.velocity, many.velocity)
    if (ratio > 0) near(one.step(20, -2), -2)
    one.reset()
    assert.equal(one.velocity, 0)
    assert.equal(one.step(0, 100), 0)
  }
  assert.throws(() => new DampedSpring(0))
  assert.throws(() => new DampedSpring(1, -0.1))
  assert.throws(() => new DampedSpring().step(-1, 0))
  assert.throws(() => new DampedSpring().step(1, NaN))
})

const flat = {
  sample: () => ({ y: 0, grade: 0, bank: 0, curvature: 0 }),
  kerb: () => 0,
  kerbHeight: 0.042,
}

test("braking pitches the nose down, lateral load rolls the body, and symmetric loads settle", () => {
  const sprung = new Suspension(),
    vehicle = new VehicleDynamics()
  const step = () => sprung.step(0.5, vehicle.tyres, flat, 0, 0, 0)
  step()
  near(sprung.heave, 0)
  near(sprung.pitch, 0)
  vehicle.step(1 / 120, { speed: 60, longitudinal: -23, lateral: 14 })
  step()
  assert.ok(sprung.heave < 0 && sprung.pitch < 0 && sprung.roll > 0)
  vehicle.resetLoads()
  for (let i = 0; i < 3; i++) step()
  near(sprung.heave, 0)
  near(sprung.pitch, 0)
  near(sprung.roll, 0)
  assert.throws(() => new Suspension({ wheelRate: 0 }), RangeError)
  assert.throws(() => sprung.step(0.1, [], flat, 0, 0, 0), RangeError)
})

test("the sprung body moves independently of wheel contacts and steering follows the inside wheel", () => {
  const spring = new Suspension(),
    car = createFormulaCar(0xd02200, 3, "rival")
  const road = { ...flat, kerb: (s, u) => Number(s > 0 && u > 0) }
  spring.step(1 / 120, new VehicleDynamics().tyres, road, 0, 0, 0)
  car.update(0, 0.32, false, false, spring)
  const fl = car.root.getObjectByName("FrontLeft")
  const fr = car.root.getObjectByName("FrontRight")
  near(fl.position.y, 0.36)
  near(fr.position.y, 0.402)
  assert.ok(car.body.position.y > 0 && car.body.position.y < 0.01)
  assert.ok(car.body.rotation.x > 0 && car.body.rotation.z > 0)
  assert.ok(Math.abs(fr.rotation.y) > Math.abs(fl.rotation.y))
  assert.throws(() => spring.step(-1, new VehicleDynamics().tyres, flat, 0, 0, 0), RangeError)
  near(spring.contact[1], 0.042)
  spring.reset()
  car.update(0, 0, false, false)
  near(fr.position.y, 0.36)
  near(car.body.position.y, 0)
  assert.deepEqual([...spring.kerbs], [0, 0, 0, 0])
})

test("cars face uphill on the climb and rotate about the banked surface normal", () => {
  const obj = new Object3D()
  const track = new Circuit("monaco")
  const p = track.sample(380)
  setRoadPose(obj, p)
  const y = new Vector3(0, 1, 0).applyQuaternion(obj.quaternion)
  const forward = new Vector3(0, 0, -1).applyQuaternion(obj.quaternion)
  near(forward.y / Math.hypot(forward.x, forward.z), p.grade)
  assert.ok(forward.y > 0.05)
  setRoadPose(obj, p, 0.5)
  near(new Vector3(0, 1, 0).applyQuaternion(obj.quaternion).distanceTo(y), 0)
  near(obj.position.y, p.y)
})

test("scene time drives the sky and disposing it releases the noise texture", () => {
  const sky = new DaylightSky()
  assert.throws(() => sky.setLight(new Vector3(), new Color()), RangeError)
  sky.dispose()
  const stage = new LevelScene(createLevel())
  const { mesh } = stage.atmosphere
  assert.equal(mesh.parent, stage.scene)
  assert.ok(!Array.from(stage.exportActors()).some((a) => a.object === mesh))
  const u = mesh.material.uniforms
  stage.setTime(12)
  near(u.light.value, 1)
  near(u.sunDirection.value.length(), 1)
  stage.setTime(0)
  near(u.light.value, 0)
  let released = false
  u.clouds.value.addEventListener("dispose", () => {
    released = true
  })
  stage.dispose()
  assert.ok(released)
})
