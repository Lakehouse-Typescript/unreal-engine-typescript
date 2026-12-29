import {
  Actor,
  World,
  Character,
  DirectionalLight,
  Component,
  type ActorOptions,
  type Vec3,
} from "../src/runtime.js"

const world = new World()
const player = world.spawn(Character, { radius: 35, mesh: "robot.glb", location: [0, 0, 200] })
const position: Vec3 = player.location
const sun = world.spawn(DirectionalLight, { intensity: 5 })
sun.intensity += 1
player.onTick((dt) => player.moveForward(dt * 300))
world
  .spawn(Actor)
  .addBox({ halfSize: [1, 2, 3] })
  .onEnter((p) => p.jump())
class Healing extends Component {
  override tick(dt: number) {
    this.owner.yaw += dt * 45
  }
}
class HealthKit extends Actor {
  health: number
  constructor(owner: World, options: ActorOptions & { health: number }) {
    super(owner, options)
    this.health = options.health
  }
}
const kit = world.spawn(HealthKit, { health: 10, location: position })
kit.health += 5
kit.addComponent(new Healing()).enabled = false
// @ts-expect-error Light settings belong to DirectionalLight.
world.spawn(Character, { intensity: 5 })
// @ts-expect-error Custom spawn options follow the subclass constructor.
world.spawn(HealthKit, { location: [0, 0, 0] })
// @ts-expect-error The custom constructor requires health.
world.spawn(HealthKit)
