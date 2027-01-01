import { Dynamics, type PhysicsBackend } from "./dynamics.js"
import { Actor, Character, World, type Vec3, type BoxComponent } from "./runtime.js"
import { validateLevel, type Level, type Placement, type Model } from "./level.js"

export interface Input {
  /** Normalized forward and lateral input, relative to the camera heading in degrees. */
  forward?: number
  right?: number
  heading?: number
  sprint?: boolean
  jump?: boolean
  interact?: boolean
}

export interface Door {
  actor: Actor
  panel: BoxComponent
  open: boolean
  angle: number
}
function modelBounds(m: Model) {
  const lo: Vec3 = [Infinity, Infinity, Infinity],
    hi: Vec3 = [-Infinity, -Infinity, -Infinity]
  m.positions.forEach((v, i) => {
    lo[i % 3] = Math.min(lo[i % 3], v)
    hi[i % 3] = Math.max(hi[i % 3], v)
  })
  const half = lo.map((v, i) => Math.max(1, (hi[i] - v) * 50))
  const center = lo.map((v, i) => (hi[i] + v) * 50)
  return { halfSize: [half[2], half[0], half[1]] as Vec3, offset: [-center[2], center[0], center[1]] as Vec3 }
}

function addCollision(actor: Actor, a: Placement, level: Level) {
  const box = (x: number, y: number, z: number, ox = 0, oy = 0, oz = z) =>
    actor.addBox({ halfSize: [x, y, z], offset: [ox, oy, oz] })
  switch (a.kind) {
    case "cottage":
      box(9, 300, 168, -241)
      for (const s of [-1, 1]) {
        box(232, 9, 168, 0, s * 291)
        box(9, 112.5, 168, 241, s * 187.5)
      }
      box(9, 75, 50, 241, 0, 285)
      box(250, 300, 95, 0, 0, 427)
      return box(7, 74, 117, 241)
    case "tower":
      box(210, 210, 530)
      break
    case "fountain":
      box(173, 173, 46)
      box(66, 66, 136)
      break
    case "pine":
    case "tree":
      box(24, 24, 180)
      break
    case "lantern":
      box(12, 12, 160)
      break
    case "rock":
      box(54, 54, 38)
      break
    case "stall":
      box(95, 176, 64)
      box(110, 190, 33, 0, 0, 246)
      break
    case "fence":
      box(11, 150, 57)
      break
    case "model":
      actor.addBox(modelBounds(level.models[a.model!]))
      break
    case "bush":
      box(55, 55, 43)
      break
    case "flowers":
      box(32, 32, 20)
      break
    default:
      box(50, 50, 50)
  }
}

/** Play state is separate from the source level. Recreate the session to restart. */
export class Session {
  readonly world: World
  readonly player: Character
  readonly collected = new Set<string>()
  readonly doors = new Map<string, Door>()
  readonly total: number
  readonly input: Input = {}
  distance = 0
  moving = false

  readonly dynamics?: Dynamics
  constructor(level: Level, physics?: PhysicsBackend) {
    validateLevel(level)
    const start = level.actors.find((a) => a.kind === "player")
    if (!start) throw new Error("Add a Player Start to play this level")
    const simulated = level.actors.some((a) => a.dynamic)
    if (simulated && !physics) throw new Error("Choose a physics-enabled viewer for movable props")
    this.world = new World({ fixedDelta: simulated ? physics?.timestep : undefined })
    this.player = this.world.spawn(Character, { ...start, mesh: start.kind })
    this.total = level.actors.filter((a) => a.kind === "crystal").length
    for (const a of level.actors) {
      if (a === start) continue
      const actor = this.world.spawn(Actor, { ...a, mesh: a.kind })
      if (a.kind === "crystal") {
        const trigger = actor.addBox({ offset: [0, 0, 98], halfSize: [38, 38, 58], trigger: true })
        trigger.onEnter((other) => {
          if (other === this.player) {
            trigger.enabled = false
            this.collected.add(actor.id)
          }
        })
      } else if (a.solid && !a.dynamic) {
        const panel = addCollision(actor, a, level)
        if (panel) this.doors.set(a.id, { actor, panel, open: false, angle: 0 })
      }
    }
    if (level.landscape === "meadow") {
      const bridge = this.world.spawn(Actor, { id: "landscape" })
      for (const y of [-152, 152]) bridge.addBox({ halfSize: [220, 9, 43], offset: [-1265, y, 43] })
    }
    if (physics && simulated) this.dynamics = new Dynamics(physics, level, this.world, this.player)
    this.player.onTick((dt) => {
      this.tick(dt)
      this.dynamics?.step(dt)
    })
  }

  get nearestDoor(): Door | undefined {
    let best: Door | undefined,
      distance = 190
    const [x, y, z] = this.player.location
    for (const door of this.doors.values()) {
      const {
        location: [u, v, w],
        yaw,
        scale,
      } = door.actor
      const r = (yaw * Math.PI) / 180
      const d = Math.hypot(u + 241 * scale * Math.cos(r) - x, v + 241 * scale * Math.sin(r) - y, w - z)
      if (d < distance) {
        best = door
        distance = d
      }
    }
    return best
  }

  interact() {
    const d = this.nearestDoor
    if (!d) return false
    if (d.open) {
      const rad = (d.actor.yaw * Math.PI) / 180
      const dx = this.player.location[0] - d.actor.location[0],
        dy = this.player.location[1] - d.actor.location[1]
      if (
        Math.abs(dx * Math.cos(rad) + dy * Math.sin(rad) - 241 * d.actor.scale) <
          this.player.radius + 8 * d.actor.scale &&
        Math.abs(dy * Math.cos(rad) - dx * Math.sin(rad)) < this.player.radius + 74 * d.actor.scale
      )
        return false
    }
    d.open = !d.open
    d.panel.enabled = !d.open
    return true
  }

  private tick(dt: number) {
    const { input, player } = this
    if (input.jump) player.jump()
    if (input.interact) this.interact()
    input.jump = input.interact = false
    const f = input.forward ?? 0,
      r = input.right ?? 0
    const angle = ((input.heading ?? 0) * Math.PI) / 180
    const step = ((input.sprint ? 680 : 385) * dt) / Math.max(1, Math.hypot(f, r))
    const dx = (Math.cos(angle) * f - Math.sin(angle) * r) * step,
      dy = (Math.sin(angle) * f + Math.cos(angle) * r) * step
    const [x, y] = player.location
    if (dx || dy) {
      player.yaw = (Math.atan2(dy, dx) * 180) / Math.PI
      player.move(dx, dy)
    }
    const delta = Math.hypot(player.location[0] - x, player.location[1] - y)
    this.moving = delta > 0.001
    this.distance += delta
    for (const door of this.doors.values())
      door.angle += (Number(door.open) - door.angle) * (1 - Math.exp(-14 * dt))
  }
}
