import type { Object3D } from "three"
import type { RoadPoint } from "./circuit.js"

/** Put an object in the road tangent frame. The extra yaw rotates around the tilted road normal. */
export function setRoadPose(object: Object3D, point: RoadPoint, yaw = 0, clearance = 0) {
  object.position.set(point.x, point.y + clearance, point.z)
  object.rotation.set(Math.atan(point.grade), -point.heading, point.bank, "YXZ")
  if (yaw) object.rotateY(-yaw)
}
