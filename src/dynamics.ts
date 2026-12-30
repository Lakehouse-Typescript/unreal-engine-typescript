import type { Level } from "./level.js"
import type { Actor, BoxComponent, Character, World, Vec3 } from "./runtime.js"

/** Structural interface so the character runtime stays usable on its own. */
export interface PhysicsBody {
  position: Vec3
  velocity: Vec3
  enabled: boolean
  yaw: number
  applyImpulse(impulse: Vec3): void
}
export interface PhysicsBackend {
  /** Seconds advanced by a single call to step(). Sessions adopt this interval for movable props. */
  readonly timestep?: number
  createBody(options: {
    type: "fixed" | "kinematic" | "dynamic"
    position: Vec3
    shape: { type: "box"; halfExtents: Vec3 } | { type: "sphere"; radius: number }
    mass?: number
    yaw?: number
    friction?: number
    restitution?: number
  }): PhysicsBody
  step(count?: number): unknown
}

/** Match the session's fixed timestep. Positions pass through the adapter in meters, Z up. */
export class Dynamics {
  readonly bodies = new Map<string, PhysicsBody>()
  private readonly props: { actor: Actor; body: PhysicsBody; bottom: number }[] = []
  private readonly walls: { box: BoxComponent; body: PhysicsBody }[] = []
  private readonly proxy: PhysicsBody
  constructor(
    readonly physics: PhysicsBackend,
    level: Level,
    world: World,
    private player: Character,
  ) {
    physics.createBody({
      type: "fixed",
      position: [0, 0, -0.5],
      shape: { type: "box", halfExtents: [100000, 100000, 0.5] },
      friction: 0.7,
    })
    const [x, y, z] = player.location
    this.proxy = physics.createBody({
      type: "kinematic",
      position: [x / 100, y / 100, (z + player.height / 2) / 100],
      shape: { type: "box", halfExtents: [player.radius / 100, player.radius / 100, player.height / 200] },
    })
    for (const actor of world.actors) {
      for (const box of actor.boxes) {
        if (box.trigger) continue
        const body = physics.createBody({
          type: "fixed",
          position: [0, 0, 0],
          shape: { type: "box", halfExtents: box.halfSize.map((v) => (v * actor.scale) / 100) as Vec3 },
          yaw: (actor.yaw * Math.PI) / 180,
        })
        this.walls.push({ box, body })
      }
    }
    for (const a of level.actors) {
      if (!a.dynamic) continue
      const actor = world.get(a.id)!
      const radius = a.scale / 2
      const ball = a.kind === "sphere"
      const body = physics.createBody({
        type: "dynamic",
        position: [a.location[0] / 100, a.location[1] / 100, a.location[2] / 100 + radius],
        shape: ball ? { type: "sphere", radius } : { type: "box", halfExtents: [radius, radius, radius] },
        yaw: (a.yaw * Math.PI) / 180,
        mass: Math.max(0.1, a.scale ** 3 * (ball ? 1.2 : 4)),
        friction: ball ? 0.19 : 0.65,
        restitution: ball ? 0.64 : 0.08,
      })
      this.props.push({ actor, body, bottom: radius })
      this.bodies.set(actor.id, body)
    }
    this.syncWalls()
  }
  private syncWalls() {
    for (const { box, body } of this.walls) {
      body.enabled = box.enabled && !box.owner.destroyed
      if (!body.enabled) continue
      const a = box.owner
      const [x, y, z] = box.offset,
        r = (a.yaw * Math.PI) / 180
      body.yaw = r
      body.position[0] = (a.location[0] + (x * Math.cos(r) - y * Math.sin(r)) * a.scale) / 100
      body.position[1] = (a.location[1] + (x * Math.sin(r) + y * Math.cos(r)) * a.scale) / 100
      body.position[2] = (a.location[2] + z * a.scale) / 100
    }
  }
  step(dt: number) {
    if (
      !Number.isFinite(dt) ||
      dt <= 0 ||
      (this.physics.timestep !== undefined && dt !== this.physics.timestep)
    )
      throw new RangeError("Use the physics timestep in seconds")
    this.syncWalls()
    const p = this.player
    for (let i = 0; i < 3; i++) {
      const target = (p.location[i] + (i === 2 ? p.height / 2 : 0)) / 100
      this.proxy.velocity[i] = (target - this.proxy.position[i]) / dt
    }
    for (const { actor, body } of this.props) if (actor.destroyed) body.enabled = false
    this.physics.step()
    for (const { actor, body, bottom } of this.props) {
      const [x, y, z] = body.position
      actor.location = [x * 100, y * 100, (z - bottom) * 100]
    }
  }
}
