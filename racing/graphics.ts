import * as T from "three"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"
import { DaylightSky } from "../src/sky.js"
import { DampedSpring } from "../src/spring.js"
import { setRoadPose } from "../src/road-pose.js"
import { tunnelMix } from "../src/race-acoustics.js"
import type { Circuit, RoadPoint } from "../src/circuit.js"
import type { Race } from "../src/race.js"
import { createFormulaCar } from "../src/race-car.js"
import { createScenery } from "../src/race-scenery.js"
import { instruments } from "./instruments.js"
import { texture } from "./track.js"
import { surfacedRoad } from "./surface.js"
import type { TyreCompound } from "../src/vehicle.js"

export const colors = [0xff2716, 0x0b80ed, 0xffac00, 0x04c9ae, 0xe4e6ee]
export const grid = [
  0xff2716, 0x0564df, 0xff9f00, 0x12b099, 0x9c53ef, 0x122859, 0xea326b, 0x06bcec, 0xdcdcdc, 0xdddc07,
]
export const drivers = ["YOU", "RICCI", "BLAKE", "MEYER", "SATO", "COSTA", "ROUX", "VEGA", "ITO", "REED"]
const numbers = [27, 14, 51, 82, 31, 6, 55, 44, 8, 12]
const up = new T.Vector3(0, 1, 0)
function dispose(root: T.Object3D) {
  root.removeFromParent()
  const materials = new Set<T.Material>()
  root.traverse((m) => {
    if (m instanceof T.Mesh) {
      m.geometry.dispose()
      if (m instanceof T.InstancedMesh) m.dispose()
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) materials.add(mat)
    }
  })
  for (const m of materials) {
    if ("map" in m && m.map instanceof T.Texture) m.map.dispose()
    m.dispose()
  }
}
function shadow() {
  const tex = texture(128, 256, (c) => {
    c.fillStyle = "#090c1c"
    c.filter = "blur(6px)"
    c.fillRect(31, 33, 66, 198)
    c.fillRect(18, 12, 92, 26)
    for (const x of [19, 89]) for (const y of [44, 185]) c.fillRect(x, y, 20, 31)
    c.filter = "blur(1px)"
    for (const x of [17, 93]) for (const y of [51, 192]) c.fillRect(x, y, 18, 14)
  })
  return new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.74, depthWrite: false })
}
export class Graphics {
  private renderer: T.WebGLRenderer
  private camera = new T.PerspectiveCamera(40, 1, 0.055, 1600)
  private scene = new T.Scene()
  private dome = new DaylightSky()
  private lightDirection = new T.Vector3()
  private viewDirection = new T.Vector3()
  private fog = new T.Fog(0xd0e6f1, 60, 805)
  private sunset = false
  private gPitch = new DampedSpring(3.4, 0.86)
  private gRoll = new DampedSpring(3.8, 0.82)
  private sun = new T.DirectionalLight(0xfff3db, 2.32)
  private landscape: ReturnType<typeof createScenery>
  private surface: T.Group
  private cars: ReturnType<typeof createFormulaCar>[] = []
  private shadows: T.Mesh[] = []
  private track: Circuit
  private compound: TyreCompound = "medium"
  private style = 0
  private width = 0
  private height = 0
  private heading: number | undefined
  private time = 0
  private lastView = -1
  private scale = 1
  private slowFrames = 0
  private fastFrames = 0
  private gauges = instruments()
  private envLight = new T.HemisphereLight(0xf0f7ff, 0xb4b9d3, 1.84)
  constructor(canvas: HTMLCanvasElement, track: Circuit) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.toneMapping = T.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.scene.fog = this.fog
    const studio = new RoomEnvironment()
    const pmrem = new T.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(studio, 0.035).texture
    this.scene.environmentIntensity = 0.63
    studio.dispose()
    pmrem.dispose()
    const { sun, scene } = this
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(1536)
    sun.shadow.bias = -0.00024
    sun.shadow.normalBias = 0.024
    sun.shadow.radius = 1.5
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 0.2, far: 200 })
    sun.shadow.camera.updateProjectionMatrix()
    scene.add(this.dome.mesh, sun, sun.target, this.envLight)
    this.setLighting(false)
    this.track = track
    this.surface = surfacedRoad(track)
    this.landscape = createScenery(track)
    scene.add(this.surface, this.landscape.root)
    const material = shadow()
    for (const [i, color] of grid.entries()) {
      const car = createFormulaCar(color, numbers[i], i === 0 ? "hero" : "rival")
      const ground = new T.Mesh(new T.PlaneGeometry(2.8, 6.4).rotateX(-Math.PI / 2), material)
      this.cars.push(car)
      this.shadows.push(ground)
      scene.add(car.root, ground)
    }
  }
  setCircuit(track: Circuit) {
    if (track === this.track) return
    dispose(this.surface)
    dispose(this.landscape.root)
    this.track = track
    this.surface = surfacedRoad(track)
    this.landscape = createScenery(track)
    this.scene.add(this.surface, this.landscape.root)
  }
  livery(index: number, compound = this.compound) {
    if (this.style === index && this.compound === compound) return
    this.compound = compound
    this.gauges.screen.removeFromParent()
    this.style = index
    dispose(this.cars[0].root)
    grid[0] = colors[index]
    this.cars[0] = createFormulaCar(grid[0], numbers[0], "hero", compound)
    this.scene.add(this.cars[0].root)
  }
  setLighting(sunset: boolean) {
    this.sunset = sunset
    if (sunset) this.lightDirection.set(0.52, 0.235, -0.88)
    else this.lightDirection.set(0.87, 1.05, -0.56)
    this.lightDirection.normalize()
    this.sun.color.setHex(sunset ? 0xffb56e : 0xfff0d5)
    this.envLight.color.setHex(sunset ? 0xd4d7ff : 0xe1efff)
    this.envLight.groundColor.setHex(sunset ? 0xb88677 : 0xb6bac7)
    this.fog.color.setHex(sunset ? 0xffc18c : 0xd8e6f1)
    this.dome.setLight(this.lightDirection, this.fog.color)
  }
  private place(i: number, p: RoadPoint, yaw = 0) {
    const car = this.cars[i].root,
      shadow = this.shadows[i]
    car.visible = shadow.visible = true
    setRoadPose(car, p, yaw, 0.009)
    setRoadPose(shadow, p, yaw, 0.026)
  }
  resetCamera() {
    this.heading = undefined
    this.gPitch.reset()
    this.gRoll.reset()
  }
  render(race: Race | null, view: number, dt: number) {
    const { camera, renderer, sun, track } = this
    const w = innerWidth,
      h = innerHeight,
      aspect = w / h,
      title = !race
    const mode = title ? -2 : view
    // Reduce pixel fill on sustained slow frames. The timing display and controls
    // stay at native resolution, and the simulation keeps its own 120 Hz clock.
    if (!title && dt > 0) {
      this.slowFrames = dt > 1 / 32 ? this.slowFrames + 1 : 0
      this.fastFrames = dt < 1 / 55 ? this.fastFrames + 1 : 0
      if ((this.slowFrames >= 14 && this.scale > 0.68) || (this.fastFrames >= 240 && this.scale < 1)) {
        this.scale =
          this.slowFrames >= 14 ? Math.max(0.68, this.scale - 0.16) : Math.min(1, this.scale + 0.16)
        this.slowFrames = this.fastFrames = 0
        this.width = 0
      }
    }
    if (this.width !== w || this.height !== h || this.lastView !== mode) {
      this.lastView = mode
      this.width = w
      this.height = h
      renderer.setPixelRatio(
        Math.min(devicePixelRatio, 1.65, Math.sqrt(2650000 / (w * h))) * (title ? 1 : this.scale),
      )
      renderer.setSize(w, h, false)
      camera.aspect = aspect
      camera.clearViewOffset()
      if (title)
        camera.setViewOffset(
          w,
          h,
          -w * (aspect < 0.98 ? 0.023 : 0.198),
          -h * (aspect < 0.98 ? 0.038 : 0.065),
          w,
          h,
        )
      this.resetCamera()
    }
    this.time += dt
    this.landscape.update(this.time)
    for (let i = 0; i < this.cars.length; i++) this.cars[i].root.visible = this.shadows[i].visible = false
    const hero = this.cars[0].root
    this.gauges.screen.visible = !!race && view === 2
    if (this.gauges.screen.visible && race) {
      if (!this.gauges.screen.parent) hero.getObjectByName("Steering wheel")!.add(this.gauges.screen)
      this.gauges.update(race.player)
    }
    if (!race) {
      const pose = track.sample(30, 0.2)
      this.place(0, pose)
      this.cars[0].update(0, 0.012, false, false)
      const a = 0.785 + Math.sin(this.time * 0.13) * 0.039
      const ratio = aspect < 0.98 ? Math.max(1, 1.2 / aspect) : Math.max(0.83, 1.78 / aspect)
      const radius = Math.min(8.36, 8.35 * ratio)
      camera.position
        .set(-Math.sin(a) * radius, 0.63 + radius * 0.114, -Math.cos(a) * radius)
        .applyAxisAngle(up, -pose.heading)
        .add(hero.position)
      camera.fov = (2 * Math.atan((Math.tan((31 * Math.PI) / 360) * 8.35 * ratio) / radius) * 180) / Math.PI
      camera.lookAt(hero.position.x, pose.y + 0.5, hero.position.z - 0.22)
    } else {
      const player = race.player
      for (const car of race.cars) {
        const i = car.id
        const p = track.sample(car.distance, car.offset)
        if (i > 0 && Math.hypot(p.x - hero.position.x, p.z - hero.position.z) > 305) continue
        this.place(i, p, car.yaw)
        const steer =
          car.speed > 3 ? Math.atan((3.514 * 9.81 * car.lateralG) / car.speed ** 2) : car.steer * 0.39
        this.cars[i].update(car.distance / 0.36, steer, car.braking, car.boosting, car.suspension)
      }
      const p = track.sample(player.distance, player.offset)
      const goal = p.heading + player.yaw
      const delta = goal - (this.heading ?? goal)
      this.heading =
        this.heading === undefined
          ? goal
          : this.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 13))
      const speed = player.speed / 95
      const shake = (0.028 * player.impact + 0.012 * player.roadFeedback) * Math.sin(race.time * 80)
      const dive = this.gPitch.step(dt, T.MathUtils.clamp(player.acceleration / 9.81, -5, 2))
      const lean = this.gRoll.step(dt, T.MathUtils.clamp(player.lateralG, -5, 5))
      const yaw = view === 0 ? this.heading : goal
      if (view === 0) {
        const back = 6.95 + 0.65 * speed + dive * 0.042
        const q = track.sample(
          player.distance - back,
          Math.max(-track.barrier + 1, Math.min(track.barrier - 1, player.offset)),
        )
        // Blend toward the road on tight bends to keep the camera inside the catch fence.
        camera.position.set(
          p.x - Math.sin(yaw) * back,
          q.y + 2.24 + speed * 0.48 + shake - dive * 0.021,
          p.z + Math.cos(yaw) * back,
        )
        const bend = Math.min(
          1,
          Math.abs(p.curvature) * 22 + Math.max(0, Math.abs(player.offset) - track.halfWidth),
        )
        camera.position.x += (q.x - camera.position.x) * bend
        camera.position.z += (q.z - camera.position.z) * bend
        const look = track.sample(player.distance + 13, player.offset * 0.81)
        const aim = aspect < 0.98 ? 0.16 - 0.13 * bend : 0.75
        const x = (look.x - p.x + Math.sin(yaw) * 13) / 2,
          z = (look.z - p.z - Math.cos(yaw) * 13) / 2
        const rise = p.y - q.y + (look.y - p.y) * aim
        camera.lookAt(p.x + x * aim, camera.position.y + rise - 0.1 * (back + 13 * aim), p.z + z * aim)
        camera.rotateZ(0.25 * p.bank + lean * 0.002)
        camera.fov = 50 + speed * 10
      } else {
        const onboard = view === 1
        const body = this.cars[0].body
        camera.position.set(
          onboard ? 0 : -lean * 0.004,
          (onboard ? 1.105 : 0.772) + shake,
          onboard ? 0.31 : -0.166 + dive * 0.003,
        )
        body.localToWorld(camera.position)
        body.getWorldQuaternion(camera.quaternion)
        camera.rotateX(onboard ? -0.139 : -0.107 + dive * 0.004)
        if (!onboard) {
          camera.rotateY(-lean * 0.011)
          camera.rotateZ(lean * 0.0045)
        }
        camera.fov = onboard ? 73 + speed * 6 : 79 + speed * 4
      }
    }
    if (!title && aspect < 1.08) camera.fov += Math.min(27, (1.08 - aspect) * 44)
    const tunnel = tunnelMix(track, race?.player.distance ?? 0)
    const light = this.sunset ? 3.95 : 3.28
    sun.intensity = T.MathUtils.lerp(light, 0.16, tunnel)
    this.envLight.intensity = T.MathUtils.lerp(this.sunset ? 1.7 : 1.6, 1.16, tunnel)
    this.scene.environmentIntensity = T.MathUtils.lerp(this.sunset ? 0.49 : 0.61, 0.24, tunnel)
    sun.target.position.copy(hero.position)
    if (race) sun.target.position.addScaledVector(camera.getWorldDirection(this.viewDirection), 12)
    sun.position.copy(sun.target.position).addScaledVector(this.lightDirection, 96)
    this.dome.setTime(this.time)
    camera.updateProjectionMatrix()
    renderer.render(this.scene, camera)
  }
}
