import { ball, crate } from "./props.js"
import * as T from "three"
import { DaylightSky } from "./sky.js"
import { createProp } from "./art.js"
import { animateExplorer, explorer } from "./character.js"
import { landscape } from "./landscape.js"
import { validateLevel, type Level, type Placement } from "./level.js"
import { type ExportActor } from "./interchange.js"
import { type Vec3 } from "./runtime.js"
import { type Session } from "./session.js"

const radians = Math.PI / 180
export function toMeters([x, y, z]: Vec3): T.Vector3 {
  return new T.Vector3(y / 100, z / 100, -x / 100)
}
export function toCentimeters(v: T.Vector3): Vec3 {
  return [-v.z * 100, v.x * 100, v.y * 100]
}

function gem() {
  const group = new T.Group()
  const core = new T.Mesh(
    new T.OctahedronGeometry(0.33),
    new T.MeshStandardMaterial({
      flatShading: true,
      color: 0xffc431,
      emissive: 0xe5790b,
      emissiveIntensity: 0.63,
      metalness: 0.27,
      roughness: 0.21,
    }),
  )
  core.scale.y = 1.46
  const ring = new T.Mesh(
    new T.TorusGeometry(0.46, 0.024, 6, 12),
    new T.MeshStandardMaterial({ color: 0xffdb59, emissive: 0xffb324, emissiveIntensity: 0.61 }),
  )
  ring.rotation.x = 0.37
  group.add(core, ring)
  group.position.y = 1.08
  return group
}
function buildObject(a: Placement, level: Level) {
  const root = new T.Group()
  switch (a.kind) {
    case "model": {
      const data = level.models[a.model!]
      const geo = new T.BufferGeometry()
      geo.setAttribute("position", new T.Float32BufferAttribute(data.positions, 3))
      geo.setAttribute("color", new T.Float32BufferAttribute(data.colors, 3))
      geo.setIndex(data.indices)
      geo.computeVertexNormals()
      root.add(new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide })))
      break
    }
    case "cube":
    case "sphere":
    case "cylinder": {
      if (a.dynamic) {
        root.add(a.kind === "sphere" ? ball(a.variant) : crate(a.variant))
        break
      }
      const g =
        a.kind === "cube"
          ? new T.BoxGeometry()
          : a.kind === "sphere"
            ? new T.SphereGeometry(0.5, 20, 12)
            : new T.CylinderGeometry(0.5, 0.5, 1, 24)
      const primitive = new T.Mesh(
        g,
        new T.MeshStandardMaterial({ color: [0xc7c4be, 0x565965, 0xe77945, 0x558bd2][a.variant % 4] }),
      )
      primitive.position.y = 0.5
      root.add(primitive)
      break
    }
    case "player":
      root.add(explorer())
      break
    case "crystal":
      root.add(gem())
      break
    default: {
      const art = createProp(a.kind, a.variant)
      const pivot = new T.Group()
      pivot.rotation.y = Math.PI
      pivot.add(art)
      if (a.kind === "cottage") {
        const hinge = new T.Group()
        hinge.name = "Hinge"
        hinge.position.set(-0.74, 0, 2.41)
        const door = createProp("door", a.variant)
        door.position.x += 0.74
        hinge.add(door)
        pivot.add(hinge)
      }
      root.add(pivot)
    }
  }
  root.userData.id = a.id
  root.userData.asset = [a.kind, a.variant, a.model, a.dynamic].join("/")
  return root
}

export function applyPlacement(root: T.Object3D, a: Placement) {
  root.position.copy(toMeters(a.location))
  root.rotation.set(0, -a.yaw * radians, 0)
  root.scale.setScalar(a.scale)
  root.name = a.name
  root.visible = true
  root.traverse((node) => {
    if (node instanceof T.Mesh) {
      node.castShadow = a.shadows
      node.receiveShadow = true
    }
  })
}
function terrainKey(level: Level) {
  return [
    level.landscape,
    level.seed,
    ...level.actors.filter((a) => a.kind === "cottage").map((a) => a.location.join(",") + "/" + a.scale),
  ].join("|")
}
function disposeTree(o: T.Object3D) {
  o.traverse((obj) => {
    if (obj instanceof T.Mesh) {
      obj.geometry.dispose()
      for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) m.dispose()
    }
  })
  o.removeFromParent()
}

/** The same scene graph can be rendered in WebGL or exported headlessly. */
export class LevelScene {
  readonly scene = new T.Scene()
  readonly objects = new Map<string, T.Group>()
  readonly sun = new T.DirectionalLight(0xfff1d9, 2.3)
  readonly ambient = new T.HemisphereLight(0xe5f4ff, 0xffe0c8, 1.77)
  readonly sky = new T.Color()
  readonly atmosphere = new DaylightSky()
  ground: T.Mesh
  private terrainKey: string
  private models: Level["models"]
  constructor(level: Level) {
    validateLevel(level)
    this.ground = landscape(level)
    this.terrainKey = terrainKey(level)
    this.models = { ...level.models }
    this.scene.background = this.sky
    this.scene.fog = new T.Fog(this.sky, 33, 79)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    Object.assign(this.sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 0.1, far: 105 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.bias = -0.0002
    this.sun.shadow.normalBias = 0.026
    this.sun.shadow.radius = 2
    this.scene.add(this.sun, this.sun.target, this.ambient, this.ground, this.atmosphere.mesh)
    this.sync(level)
  }

  setTime(hour: number) {
    const phase = ((hour - 6) * Math.PI) / 12
    const elevation = Math.sin(phase),
      day = T.MathUtils.smoothstep(elevation, -0.11, 0.55)
    this.sun.position.set(39 * Math.cos(phase), Math.max(4, elevation * 37), 18)
    this.sun.intensity = Math.max(0, elevation) ** 0.5 * 2.5
    this.sun.color.set(0xff9855).lerp(new T.Color(0xfff1d6), day)
    this.ambient.intensity = 0.73 + day * 1.26
    this.ambient.color.set(0x9daefa).lerp(new T.Color(0xe0f1ff), day)
    this.ambient.groundColor.set(0x82669c).lerp(new T.Color(0xffdfc4), day)
    this.sky.set(0x26335d).lerp(new T.Color(0xffc189), T.MathUtils.smoothstep(elevation, -0.22, 0.1))
    this.sky.lerp(new T.Color(0x9edcfb), day)
    this.atmosphere.setLight(this.sun.position, this.sky, T.MathUtils.smoothstep(elevation, -0.1, 0.12))
    ;(this.scene.fog as T.Fog).color.copy(this.sky)
  }
  sync(level: Level) {
    const key = terrainKey(level)
    if (this.terrainKey !== key) {
      disposeTree(this.ground)
      this.ground = landscape(level)
      this.scene.add(this.ground)
      this.terrainKey = key
    }
    this.setTime(level.sun)
    const live = new Set(level.actors.map((a) => a.id))
    for (const [id, obj] of this.objects)
      if (!live.has(id)) {
        disposeTree(obj)
        this.objects.delete(id)
      }
    for (const a of level.actors) {
      let o = this.objects.get(a.id)
      if (
        !o ||
        o.userData.asset !== [a.kind, a.variant, a.model, a.dynamic].join("/") ||
        (a.model && this.models[a.model] !== level.models[a.model])
      ) {
        if (o) disposeTree(o)
        o = buildObject(a, level)
        this.objects.set(a.id, o)
        this.scene.add(o)
      }
      applyPlacement(o, a)
      if (a.kind === "cottage") o.getObjectByName("Hinge")!.rotation.y = 0
      if (a.dynamic && a.kind === "sphere") o.children[0].quaternion.identity()
      if (a.kind === "player") animateExplorer(o, 0, 0, false, true)
      if (a.kind === "crystal") {
        o.children[0].rotation.y = 0
        o.children[0].position.y = 1.08
      }
    }
    this.models = { ...level.models }
  }
  /** Update visual transforms after any number of fixed steps. */
  present(session: Session) {
    const t = session.world.time
    this.atmosphere.setTime(t)
    for (const [id, obj] of this.objects) {
      const actor = session.world.get(id)
      obj.visible = !!actor && !session.collected.has(id)
      if (!actor || !obj.visible) continue
      const next = toMeters(actor.location)
      if (actor.mesh === "sphere" && session.dynamics?.bodies.has(id)) {
        const delta = next.clone().sub(obj.position)
        const axis = new T.Vector3(delta.z, 0, -delta.x)
        if (axis.lengthSq() > 1e-10) {
          const angle = axis.length() / (0.5 * actor.scale)
          axis.normalize().applyAxisAngle(new T.Vector3(0, 1, 0), actor.yaw * radians)
          obj.children[0].rotateOnWorldAxis(axis, angle)
        }
      }
      obj.position.copy(next)
      obj.rotation.y = -actor.yaw * radians
      obj.scale.setScalar(actor.scale)
      if (actor === session.player)
        animateExplorer(obj, t, session.distance, session.moving, session.player.grounded)
      if (actor.mesh === "crystal") {
        const child = obj.children[0]
        child.rotation.y = t * 2.2
        child.position.y = 1.09 + Math.sin(t * 3.4) * 0.13
      }
      const door = session.doors.get(id)
      if (door) obj.getObjectByName("Hinge")!.rotation.y = door.angle * 1.67
    }
  }
  *exportActors(): IterableIterator<ExportActor> {
    yield { id: "landscape", name: "Landscape", object: this.ground }
    yield { id: "sun", name: "Sun", object: this.sun }
    for (const [id, object] of this.objects) yield { id, name: object.name, object }
  }
  dispose() {
    this.atmosphere.dispose()
    disposeTree(this.scene)
    this.sun.shadow.dispose()
    this.objects.clear()
    this.scene.clear()
  }
}

/** Third-person camera with a shortened boom near walls. */
export function followPlayer(
  camera: T.PerspectiveCamera,
  session: Session,
  heading: number,
  pitch = 17,
  range = 4.45,
) {
  const p = session.player
  const focus = toMeters(p.location)
  focus.y += 1.24
  const dir = new T.Vector3(
    -Math.sin(heading * radians) * Math.cos(pitch * radians),
    Math.sin(pitch * radians),
    Math.cos(heading * radians) * Math.cos(pitch * radians),
  )
  const tip = focus.clone().addScaledVector(dir, range)
  const hit = session.world.lineTrace(toCentimeters(focus), toCentimeters(tip), p)
  const distance = hit ? Math.max(0.09, hit.distance * 0.01 - 0.17) : range
  camera.position.copy(focus).addScaledVector(dir, distance)
  camera.lookAt(focus)
  return distance
}
