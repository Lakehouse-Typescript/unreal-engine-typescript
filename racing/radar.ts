import type { Race } from "../src/race.js"

type Vector = [number, number, number]
interface Body {
  position: Vector
  yaw: number
  enabled: boolean
}
interface QueryWorld {
  createBody(options: { type: "kinematic"; shape: { type: "box"; halfExtents: Vector } }): Body
  castRay?(origin: Vector, dir: Vector, length: number): { distance: number } | null
}

// The offline build injects the optional physics peer when it is available.
declare const PhysicsWorld: (new () => QueryWorld) | undefined
export class Radar {
  private world = typeof PhysicsWorld === "function" ? new PhysicsWorld() : undefined
  private bodies: Body[] = []
  sample(race: Race) {
    const p = race.player,
      world = this.world
    let left = false,
      right = false,
      rear = false
    if (race.cars.length === 1) return { left, right, rear }
    const road = race.track.sample(p.distance, p.offset)
    const [front, across, up] = p.actor.location,
      heading = (p.actor.yaw * Math.PI) / 180
    const cos = Math.cos(heading),
      sin = Math.sin(heading)
    for (let j = 1; j < race.cars.length; j++) {
      const c = race.cars[j]
      const dx = (c.actor.location[0] - front) / 100,
        dy = (c.actor.location[1] - across) / 100
      const x = cos * dx + sin * dy,
        y = cos * dy - sin * dx
      // Vehicles can pass over each other on different streets. Measure height
      // relative to our tangent plane so a steep ascent still counts as traffic.
      const along = x * Math.cos(p.yaw) - y * Math.sin(p.yaw)
      const side = y * Math.cos(p.yaw) + x * Math.sin(p.yaw)
      const localHeight = (c.actor.location[2] - up) / 100 - along * road.grade - side * Math.tan(road.bank)
      const nearby = c.finishTime === null && Math.abs(localHeight) < 1.45
      if (world?.castRay) {
        const body = (this.bodies[j] ??= world.createBody({
          type: "kinematic",
          shape: { type: "box", halfExtents: [2.69, 1, 0.5] },
        }))
        body.position = [x, y, 0]
        body.yaw = (c.actor.yaw * Math.PI) / 180 - heading
        body.enabled = nearby && Math.abs(x) < 20 && Math.abs(y) < 9
      } else if (nearby) {
        if (Math.abs(x) < 4.8 && Math.abs(y) < 6) {
          if (y < 0) left = true
          else right = true
        }
        if (x < 0 && x > -16 && Math.abs(y) < 1.8) rear = true
      }
    }
    if (world?.castRay) {
      for (const s of [-2, 0, 2]) {
        left ||= !!world.castRay([s, 0, 0], [0, -1, 0], 5)
        right ||= !!world.castRay([s, 0, 0], [0, 1, 0], 5)
        rear ||= !!world.castRay([-2.6, s * 0.42, 0], [-1, 0, 0], 11)
      }
    }
    return { left, right, rear }
  }
}
