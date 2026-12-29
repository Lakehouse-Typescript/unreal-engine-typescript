import type { Circuit } from "./circuit.js"
import { CrossingTimes } from "./intervals.js"
import { Actor, World } from "./runtime.js"
import { Suspension } from "./suspension.js"
import { VehicleDynamics, type TyreCompound, type VehicleInput } from "./vehicle.js"

export interface RaceOptions {
  laps?: number
  mode?: "race" | "time"
  assist?: boolean
  difficulty?: "rookie" | "sport" | "pro"
  gearbox?: "auto" | "manual"
  compound?: TyreCompound
}

export interface DriverInput {
  /** Accelerator and brake range from zero to one. */
  throttle: number
  brake: number
  /** Negative turns left and positive turns right. */
  steer: number
  boost: boolean
}

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v))
const approach = (v: number, target: number, rate: number, dt: number) =>
  v + (target - v) * (1 - Math.exp(-rate * dt))
const limits = [27, 36, 46, 55, 65, 75, 85, 99]
const shiftRpm = 12500
const redline = 13000
const shiftDuration = 0.1
const engineSpeed = (speed: number, gear: number) => (speed * shiftRpm) / limits[gear - 1]
const carWidth = 2.02
const carLength = 5.24
const mass = 805 // kg, including the driver and a short fuel load
const storage = 4000 // kJ

/** Race coordinates use meters and seconds. The linked actor uses world centimeters and degrees. */
export class RaceCar {
  readonly suspension = new Suspension()
  readonly vehicle: VehicleDynamics

  get tyres() {
    return this.vehicle.tyres
  }

  /** Average tread temperature in degrees Celsius. */
  get tyreTemp() {
    return this.vehicle.temperature
  }
  /** Average fraction of tread consumed. */
  get tyreWear() {
    return this.vehicle.wear
  }
  get gripUsed() {
    return this.vehicle.gripUsed
  }
  /** Total aerodynamic load in newtons. */
  get downforce() {
    return this.vehicle.downforce
  }
  get kerb() {
    return this.vehicle.kerb
  }
  get roadFeedback() {
    return this.vehicle.roadFeedback
  }

  yaw = 0
  steer = 0
  gear = 1
  rpm = 4300
  energy = 1
  boosting = false
  braking = false
  throttle = 0
  brake = 0
  /** Net electric power in kW. Regeneration is negative. */
  ersPower = 0
  /** Longitudinal acceleration in m/s², and signed lateral load in g. */
  acceleration = 0
  lateralG = 0
  impact = 0
  offTrack = false
  slipstream = 0
  skid = 0
  lap = 1
  sector = 1
  lapTime = 0
  readonly lapTimes: number[] = []
  /** Completed sector durations, in crossing order across all laps. */
  readonly sectorTimes: number[] = []
  finishTime: number | null = null

  constructor(
    readonly id: number,
    readonly actor: Actor,
    public distance: number,
    public offset: number,
    public speed: number,
    readonly compound: TyreCompound = "medium",
  ) {
    this.vehicle = new VehicleDynamics({ mass, compound })
    this.updateEngine()
  }

  get bestLap(): number | null {
    return this.lapTimes.length ? Math.min(...this.lapTimes) : null
  }

  /** The automatic gearbox uses separate upshift and downshift points to hold a steady gear. */
  updateEngine(automatic = true) {
    if (automatic) {
      while (this.gear < limits.length && this.speed > limits[this.gear - 1]) this.gear++
      while (this.gear > 1 && this.speed < limits[this.gear - 2] - 2.2) this.gear--
    }
    const idle = automatic || this.gear === 1 ? 4300 + this.throttle * 3600 : 4300
    this.rpm = Math.round(clamp(engineSpeed(this.speed, this.gear), idle, redline))
  }
}

interface DriverState {
  crossings: CrossingTimes
  previous: number
  lapStart: number
  sectorStart: number
  depleted: boolean
  collisionCooldown: number
  recovery: number
  stopped: number
}

const pace = { rookie: 0.88, sport: 0.99, pro: 1.032 }

function manualDrive(car: RaceCar, remaining: number) {
  const rpm = engineSpeed(car.speed, car.gear)
  // The clutch supports a first-gear launch. Tall gears reduce wheel torque at low speed.
  const pull = clamp(Math.max(limits[0] / limits[car.gear - 1], rpm / 10000)) ** 2
  const limiter = clamp((redline - rpm) / 300)
  const transfer = 1 - 0.65 * Math.sin((Math.PI * remaining) / shiftDuration) ** 2
  return pull * limiter * transfer
}

// Electric power is limited by pack charge, driven-wheel grip and the high-speed taper.
// Harvesting draws from the requested deceleration, so it never adds a second braking force.
function powertrain(
  car: RaceCar,
  state: DriverState,
  dt: number,
  boost: boolean,
  transmission: number,
  contact: Omit<VehicleInput, "longitudinal">,
) {
  const { speed: v, throttle, brake } = car
  const surface = contact.surface ?? 0
  const v2 = v * v
  const demand = throttle * (1 - brake) * transmission
  const drag = 0.00084 * v2 * (1 - 0.34 * car.slipstream)
  const braking = brake * (13.8 + 0.00234 * v2) * (1 - 0.46 * surface)
  const coast = (1 - throttle) * (1 - brake) * 1.65
  const engine = Math.min(20.5, 405000 / (mass * Math.max(v, 1))) * demand
  if (car.energy >= 0.1) state.depleted = false
  const available = v >= 50 / 3.6 && brake < 0.025 && !state.depleted
  const taper = clamp((355 - v * 3.6) / 65)
  const normal = 200 * clamp((car.energy - 0.16) / 0.42)
  const extra = boost && throttle > 0.4 ? 150 : 0
  const requested = available ? Math.min((normal + extra) * taper * demand, (car.energy * storage) / dt) : 0
  const drive = engine + (requested * 1000) / (mass * Math.max(v, 1))
  // Holding the brake at rest should leave the chassis on its static springs.
  const forces = car.vehicle.step(dt, {
    ...contact,
    longitudinal: Math.max(-v / dt, drive - braking - coast),
  })

  // Account for electrical power only when the rear tyres can transmit it.
  const applied = Math.max(0, forces.tyreLongitudinal + braking + coast - engine)
  const electric = Math.min(requested, (applied * mass * v) / 1000)
  const regen = Math.min(
    350,
    (mass * v * Math.min(Math.max(0, -forces.tyreLongitudinal), braking * 0.56 + coast * 0.62)) / 1000,
    ((1 - car.energy) * storage) / dt,
  )
  car.boosting = extra > 0 && electric > normal * taper * demand + 0.001
  car.ersPower = electric - regen
  car.energy = clamp(car.energy - (car.ersPower * dt) / storage)
  if (car.energy < 1e-9) {
    car.energy = 0
    state.depleted = true
  }
  const loss = 0.44 + drag + surface * (2 + 0.26 * v)
  car.speed = clamp(v + dt * (forces.longitudinal - loss), 0, 99)
  car.acceleration = (car.speed - v) / dt
  return forces
}

/** Fixed-step racing on a closed circuit. The caller starts the clock by advancing this world. */
export class Race {
  readonly world = new World({ fixedDelta: 1 / 120 })
  readonly cars: RaceCar[]
  readonly player: RaceCar
  readonly input: DriverInput = { throttle: 0, brake: 0, steer: 0, boost: false }
  readonly laps: number
  readonly mode: NonNullable<RaceOptions["mode"]>
  readonly difficulty: NonNullable<RaceOptions["difficulty"]>
  readonly gearbox: NonNullable<RaceOptions["gearbox"]>
  readonly compound: TyreCompound
  assist: boolean
  private shiftRemaining = 0
  private readonly states: DriverState[]
  private readonly speeds: Float64Array
  private readonly spacing: number

  constructor(
    readonly track: Circuit,
    options: RaceOptions = {},
  ) {
    this.laps = options.laps ?? 3
    this.mode = options.mode ?? "race"
    this.difficulty = options.difficulty ?? "sport"
    this.gearbox = options.gearbox ?? "auto"
    this.compound = options.compound ?? "medium"
    this.assist = options.assist ?? true
    if (!Number.isInteger(this.laps) || this.laps < 1 || this.laps > 99)
      throw new RangeError("Choose 1 to 99 laps")
    if (this.mode !== "race" && this.mode !== "time") throw new RangeError("Choose race or time mode")
    if (!Object.hasOwn(pace, this.difficulty)) throw new RangeError("Choose rookie, sport or pro difficulty")
    if (this.gearbox !== "auto" && this.gearbox !== "manual")
      throw new RangeError("Choose auto or manual gearbox")
    if (typeof this.assist !== "boolean") throw new TypeError("Use a boolean for driving assistance")

    // First estimate apex speeds from lateral grip including downforce. A backward pass
    // propagates braking distances around the seam, using v² = u² + 2 a d.
    const n = Math.ceil(track.length / 2)
    this.speeds = new Float64Array(n)
    this.spacing = track.length / n
    // A racing line rounds short kinks. Measure its bend over a longer chord on a wide road.
    const span = 1.9 * track.halfWidth
    for (let i = 0; i < n; i++) {
      const distance = i * this.spacing
      const turn = track.sample(distance + span).heading - track.sample(distance - span).heading
      const k = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / (2 * span)
      this.speeds[i] = Math.min(98, Math.sqrt(17.2 / Math.max(0.001, k - 0.00375)))
    }
    for (let j = 2 * n - 1; j >= 0; j--) {
      const i = j % n,
        next = this.speeds[(i + 1) % n]
      const deceleration = 13.25 + 0.00284 * next * next
      this.speeds[i] = Math.min(this.speeds[i], Math.sqrt(next * next + 2 * deceleration * this.spacing))
    }

    this.cars = Array.from({ length: this.mode === "time" ? 1 : 10 }, (_, id) => {
      const grid = id === 0 ? 5 : id <= 5 ? id - 1 : id
      const actor = this.world.spawn(Actor, {
        id: "car-" + id,
        name: id === 0 ? "Player" : "Rival " + id,
        mesh: "formula",
      })
      const car =
        this.mode === "time"
          ? new RaceCar(id, actor, 0, 0, Math.min(74, this.targetSpeed(0) * 0.96), this.compound)
          : new RaceCar(
              id,
              actor,
              -6 - grid * 8,
              grid % 2 === 0 ? -3 : 3,
              0,
              id === 0 ? this.compound : "medium",
            )
      this.sync(car)
      return car
    })
    this.states = this.cars.map((c) => ({
      crossings: new CrossingTimes(c.distance, this.laps * track.length),
      previous: c.distance,
      lapStart: 0,
      sectorStart: 0,
      depleted: false,
      collisionCooldown: 0,
      recovery: 0,
      stopped: 0,
    }))
    this.player = this.cars[0]
    this.player.actor.onTick((dt) => this.tick(dt))
  }

  get time() {
    return this.player.finishTime ?? this.world.time
  }
  get finished() {
    return this.player.finishTime !== null
  }

  get standings(): RaceCar[] {
    return [...this.cars].sort((a, b) => {
      if (a.finishTime !== null || b.finishTime !== null)
        return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity)
      return b.distance - a.distance
    })
  }

  /** Signed seconds behind the reference at the trailing car's distance. Both must cross the line first. */
  interval(car: RaceCar, reference: RaceCar = this.player): number | null {
    if (this.cars[car.id] !== car || this.cars[reference.id] !== reference) return null
    if (car === reference) return 0
    if (car.finishTime !== null && reference.finishTime !== null) return car.finishTime - reference.finishTime
    const a = this.states[car.id].crossings
    const b = this.states[reference.id].crossings
    if (!a.started || !b.started) return null
    if (a.distance === b.distance) return 0
    const behind = a.distance < b.distance
    const crossing = behind ? b.at(a.distance) : a.at(b.distance)
    if (crossing === null) return null
    const seconds = Math.max(0, this.time - crossing)
    return behind ? seconds : -seconds
  }

  /** Recommended speed in m/s at any signed or multi-lap track distance. */
  targetSpeed(distance: number) {
    if (!Number.isFinite(distance)) throw new RangeError("Use a finite race distance")
    const n = this.speeds.length,
      f = (((distance / this.spacing) % n) + n) % n
    const i = Math.floor(f)
    return this.speeds[i % n] + (this.speeds[(i + 1) % n] - this.speeds[i % n]) * (f - i)
  }

  step(count = 1): this {
    if (!this.finished) this.world.step(count)
    return this
  }

  advance(seconds: number): number {
    return this.finished ? 0 : this.world.advance(seconds)
  }

  /** Select the next (+1) or previous (-1) gear. Returns false if the shift is unavailable or unsafe. */
  shift(direction: 1 | -1): boolean {
    if (this.gearbox !== "manual" || this.finished || this.shiftRemaining > 0 || this.states[0].recovery > 0)
      return false
    if (direction !== 1 && direction !== -1) return false
    const car = this.player
    const gear = car.gear + direction
    if (gear < 1 || gear > limits.length || (direction < 0 && engineSpeed(car.speed, gear) > redline))
      return false
    car.gear = gear
    car.updateEngine(false)
    this.shiftRemaining = shiftDuration
    return true
  }

  /** Put the player back on a clear line at the same course distance. */
  recover(): void {
    if (!this.finished) this.rejoin(this.player)
  }

  private rejoin(car: RaceCar) {
    const edge = this.track.halfWidth - 1.1
    const room = [0, -2.7, 2.7, -edge, edge].find((offset) =>
      this.cars.every(
        (other) =>
          other === car ||
          other.finishTime !== null ||
          Math.abs(this.gap(car, other)) > (car === this.player ? carLength : 10) ||
          Math.abs(other.offset - offset) > carWidth + 0.25,
      ),
    )
    if (room === undefined) return
    car.offset = room
    car.speed = Math.min(car.speed, 12)
    car.steer = car.yaw = car.skid = car.impact = car.slipstream = 0
    car.acceleration = car.lateralG = car.ersPower = car.throttle = car.brake = 0
    car.offTrack = car.boosting = car.braking = false
    this.states[car.id].recovery = 0.45
    this.states[car.id].stopped = 0
    if (car === this.player) this.shiftRemaining = 0
    car.suspension.reset()
    car.vehicle.resetLoads()
    car.updateEngine()
    this.sync(car)
  }

  private sync(car: RaceCar) {
    const p = this.track.sample(car.distance, car.offset)
    car.actor.location = [-p.z * 100, p.x * 100, p.y * 100]
    car.actor.yaw = ((p.heading + car.yaw) * 180) / Math.PI
  }

  /** Nearest signed separation on the physical track, including lapped traffic. */
  private gap(a: RaceCar, b: RaceCar) {
    const d = b.distance - a.distance
    return d - Math.round(d / this.track.length) * this.track.length
  }

  private tick(dt: number) {
    if (this.finished) return
    for (const car of this.cars) this.states[car.id].previous = car.distance
    for (const car of this.cars) {
      if (car.finishTime === null) this.drive(car, dt)
      else {
        // Keep the finish straight clear while the rest of the field is still racing.
        car.speed = approach(car.speed, 22, 0.72, dt)
        car.offset = approach(car.offset, this.track.halfWidth - 1.2, 0.48, dt)
        car.yaw = approach(car.yaw, 0, 4, dt)
        car.impact = Math.max(0, car.impact - dt * 3)
        car.distance += car.speed * dt
        car.updateEngine()
        this.sync(car)
      }
    }
    for (let i = 0; i < this.cars.length; i++) {
      const a = this.cars[i]
      if (a.finishTime !== null) continue
      for (let j = i + 1; j < this.cars.length; j++) {
        const b = this.cars[j]
        if (b.finishTime === null) this.contact(a, b)
      }
    }
    for (const car of this.cars) {
      if (car.finishTime !== null) continue
      this.barrier(car)
      this.timing(car, dt)
      const state = this.states[car.id]
      state.crossings.record(
        state.previous,
        car.distance,
        this.world.time - dt,
        car.finishTime ?? this.world.time,
      )
      car.updateEngine(car !== this.player || this.gearbox === "auto")
      this.sync(car)
    }
  }

  private drive(car: RaceCar, dt: number) {
    const state = this.states[car.id]
    // A stalled rival can rejoin beside a blocked lane, just like a player using recovery.
    state.stopped = car.speed < 1 ? state.stopped + dt : 0
    if (car !== this.player && state.stopped > 2) this.rejoin(car)
    state.collisionCooldown = Math.max(0, state.collisionCooldown - dt)
    state.recovery = Math.max(0, state.recovery - dt)
    car.impact = Math.max(0, car.impact - dt * 2.9)
    const v = car.speed,
      s = car.distance,
      u = car.offset
    const road = this.track.sample(s, u)
    const k = road.curvature
    const target = this.targetSpeed(s)
    const human = car === this.player
    const assisted = !human || this.assist
    const turnIn = assisted && (Math.abs(k) * v * v > 11 || this.targetSpeed(s + v * 0.75) < v + 2)
    const lateralSpeed = v * Math.sin(car.yaw)
    let trafficBrake = 0
    let wake = 0,
      roomAhead = Infinity,
      leader: RaceCar | undefined
    let left = -5.55,
      right = 5.55
    for (const other of this.cars) {
      if (other === car || other.finishTime !== null) continue
      const delta = this.states[other.id].previous - s
      const d = delta - Math.round(delta / this.track.length) * this.track.length,
        lateral = u - other.offset
      if (d > 0 && d < 65) {
        const draft =
          clamp((other.speed - 14) / 28) * clamp(1 - Math.abs(lateral) / 3.5) * clamp((65 - d) / 45)
        wake = Math.max(wake, draft)
        if (Math.abs(lateral) < carWidth + 0.55 && d < roomAhead) {
          roomAhead = d
          leader = other
        }
      }
      if (assisted && Math.abs(d) < 40) {
        // Watch the other car's path through turn-in, including a lane change under braking.
        const across = other.speed * Math.sin(other.yaw)
        const predicted = lateral + clamp((lateralSpeed - across) * 0.32, -1.5, 1.5)
        const queue = turnIn && Math.abs(lateral) < 5.5 && d > 1
        if (
          queue ||
          (d > carLength - 0.1 &&
            (Math.abs(lateral) < carWidth + 0.2 || Math.abs(predicted) < carWidth + 0.3))
        ) {
          const cushion = d - carLength - 1.25 - 0.03 * v
          trafficBrake = Math.max(trafficBrake, clamp((v - other.speed - cushion) / 3.8))
        }
        if (Math.abs(d) < 19 && Math.abs(lateral) > 1) {
          // Hold the passing lane until the cars have cleared each other.
          const margin = 3.05 * clamp((19 - Math.abs(d)) / 10)
          if (lateral > 0) left = Math.max(left, other.offset + margin + clamp(across * 0.24, 0, 0.9))
          else right = Math.min(right, other.offset - margin + clamp(across * 0.24, -0.9, 0))
        }
      }
    }
    car.slipstream = approach(car.slipstream, wake, 5, dt)
    const surface = clamp((Math.abs(u) - this.track.halfWidth + 0.4) / 1.55)
    let throttle = 1,
      brake = 0,
      steer = 0,
      boost = false
    let laneRequest = 0
    if (human) {
      const input = this.input
      throttle = Number.isFinite(input.throttle) ? clamp(input.throttle) : 0
      brake = Number.isFinite(input.brake) ? clamp(input.brake) : 0
      steer = Number.isFinite(input.steer) ? clamp(input.steer, -1, 1) : 0
      boost = input.boost
      if (this.assist) {
        // Brake for the safe line. Steering into an apex lets a driver carry a little more pace.
        const speedLimit = target * (0.965 + 0.06 * clamp(steer * Math.sign(k)))
        brake = Math.max(brake, clamp((v - speedLimit + 0.15) / 3.1))
      }
    } else {
      // Carry a stagger through the launch, then angle from the outside toward the apex.
      const ahead = this.track.sample(s + v * 0.28).curvature
      const entry = this.track.sample(s + v * 1.3).curvature
      const racingLine = clamp(ahead * 155 - entry * 75, -3.8, 3.8)
      const onLeft = car.id <= 5 ? car.id % 2 === 1 : car.id % 2 === 0
      let lane = approach(onLeft ? -3 : 3, racingLine, 1, Math.max(0, s - 5) / 55)
      let speedLimit =
        target *
        (pace[this.difficulty] + 0.023 * Math.sin(car.id * 4.67) + 0.009 * Math.cos(s * 0.012 + car.id))
      if (
        leader &&
        roomAhead < 32 &&
        (!turnIn || leader.speed < 8) &&
        (s > 0 || v > leader.speed + 2 || roomAhead < 9)
      ) {
        const side =
          Math.abs(u - leader.offset) > 0.75
            ? Math.sign(u - leader.offset)
            : leader.offset > 1
              ? -1
              : leader.offset < -1
                ? 1
                : car.id % 2
                  ? 1
                  : -1
        const pass = clamp((32 - roomAhead) / 18)
        const closing = Math.max(0, v - leader.speed)
        const clearance = 3 + 2.5 * clamp((closing - 2) / 12)
        lane += (clamp(leader.offset + side * clearance, -5.2, 5.2) - lane) * pass
      }
      lane = left <= right ? clamp(lane, left, right) : (left + right) / 2
      lane = clamp(lane, -this.track.halfWidth + 1.3, this.track.halfWidth - 1.3)
      laneRequest = (lane - u) * 7.6 - lateralSpeed * 4.6
      steer = clamp((laneRequest + v * v * k) / Math.max(5, 19 + 0.004 * v * v), -1, 1)
      throttle =
        clamp((speedLimit - v) * 0.45 + 0.45) *
        clamp(pace[this.difficulty] + 0.038 * Math.cos(car.id * 3.2), 0.72, 1)
      if (this.world.time < 0.055 * ((car.id * 7) % 5)) throttle = 0
      brake = clamp((v - speedLimit) / 2.3)
      boost =
        this.difficulty !== "rookie" &&
        v > 42 &&
        target > v + 9 &&
        Math.abs(k) < 0.003 &&
        (this.difficulty === "pro" || roomAhead < 28)
    }
    if (!human || Math.abs(steer) < 0.25) brake = Math.max(brake, trafficBrake)
    if (state.recovery > 0) {
      throttle = steer = brake = 0
      boost = false
    }
    car.steer = approach(car.steer, steer, steer === 0 ? 13 : 8.8, dt)
    car.braking = brake > 0.07
    car.throttle = throttle * (1 - clamp(brake * 3))
    car.brake = brake
    let transmission = 1
    if (human && this.gearbox === "manual") {
      this.shiftRemaining = this.shiftRemaining <= dt + 1e-9 ? 0 : this.shiftRemaining - dt
      transmission = manualDrive(car, this.shiftRemaining)
    }
    // The road frame rotates under the car. Tyres must first supply the
    // centripetal acceleration to hold a line, then any requested lane change.
    const metric = clamp(1 - k * u, 0.72, 1.28)
    const required = (k * v * v * Math.cos(car.yaw)) / metric
    const steeringLimit = 0.145 * v * v
    if (human) {
      const hands = Math.abs(car.steer)
      const centering = this.assist ? u * (0.76 + surface * 2.2) * (1 - hands) : 0
      const steering = Math.min(19.7 + 0.00445 * v * v, steeringLimit)
      laneRequest =
        car.steer * steering * (this.assist ? 0.92 : 1.12) -
        lateralSpeed * (this.assist ? 3.75 : 1.55) -
        centering
      if (this.assist && left <= right && (u < left || u > right)) {
        const edge = this.track.halfWidth - 1.3
        const lane = clamp(clamp(u, left, right), -edge, edge)
        laneRequest += clamp((lane - u) * 9, -12, 12) * (1 - hands)
      }
    }
    const request = laneRequest + (human && !this.assist ? 0 : required)
    const forces = powertrain(car, state, dt, boost, transmission, {
      speed: v,
      lateral: clamp(request, -steeringLimit, steeringLimit),
      grade: road.grade,
      bank: road.bank,
      wake: car.slipstream,
      surface,
      kerb: car.suspension.kerbs,
      tractionControl: !human || this.assist,
    })
    const speed = car.speed
    const longitudinal = (speed * Math.cos(car.yaw)) / metric
    const roadRate = k * longitudinal
    const lateral = forces.lateral
    car.lateralG = lateral / 9.81
    car.skid = approach(car.skid, Math.max(forces.slip, forces.spin, 0.65 * surface), 9, dt)
    // A missed braking point must send the car wide even when a chicane reverses
    // direction a few meters later. Limit countersteer help to assisted driving.
    const yawLimit = human && !this.assist ? 1.05 : Math.min(0.65, Math.atan2(20, Math.max(1, speed)))
    car.yaw = clamp(car.yaw + (lateral / Math.max(speed, 1) - roadRate) * dt, -yawLimit, yawLimit)
    if (speed < 2) car.yaw = approach(car.yaw, 0, 5, dt)
    car.offset += speed * Math.sin(car.yaw) * dt
    car.distance += longitudinal * dt
    car.suspension.step(dt, car.tyres, this.track, car.distance, car.offset, car.yaw)
  }

  private barrier(car: RaceCar) {
    const limit = this.track.barrier - carWidth / 2 - 1.6 * Math.abs(Math.sin(car.yaw))
    if (Math.abs(car.offset) > limit) {
      const side = Math.sign(car.offset)
      car.offset = side * limit
      const normalSpeed = car.speed * Math.sin(car.yaw) * side
      if (normalSpeed > 0) {
        const hit = clamp(normalSpeed / 15)
        car.speed *= 1 - 0.36 * hit
        car.yaw = -side * Math.min(0.15, Math.abs(car.yaw) * 0.45)
        car.impact = Math.max(car.impact, hit)
      }
    }
    car.offTrack = Math.abs(car.offset) > this.track.halfWidth
  }

  private contact(a: RaceCar, b: RaceCar) {
    const gap = this.gap(a, b),
      side = b.offset - a.offset
    const along = carLength - Math.abs(gap)
    const across = carWidth - Math.abs(side)
    if (along <= 0 || across <= 0) return
    const rear = gap > 0 ? a : b,
      front = gap > 0 ? b : a
    const closing = Math.max(0, rear.speed - front.speed)
    const relative = Math.abs(a.speed * Math.sin(a.yaw) - b.speed * Math.sin(b.yaw))
    const rearEnd = along < across
    if (rearEnd) {
      // Correct from the rear only. The positional correction cannot award a checkpoint.
      rear.distance = Math.max(this.states[rear.id].previous, rear.distance - along)
      if (closing > 0) {
        rear.speed = Math.max(0, front.speed - 0.09 * closing)
        front.speed = Math.min(99, front.speed + 0.16 * closing)
      }
    } else {
      const direction = Math.sign(side) || 1
      a.offset -= direction * across * 0.5
      b.offset += direction * across * 0.5
      a.yaw = Math.min(-0.012, direction * a.yaw) * direction
      b.yaw = Math.max(0.012, direction * b.yaw) * direction
    }
    const sa = this.states[a.id],
      sb = this.states[b.id]
    const normalSpeed = rearEnd ? closing : relative
    if (normalSpeed > 1 && sa.collisionCooldown === 0 && sb.collisionCooldown === 0) {
      const hit = clamp(normalSpeed / (rearEnd ? 24 : 12), 0.12, 1)
      a.impact = b.impact = hit
      a.speed *= 1 - 0.048 * hit
      b.speed *= 1 - 0.048 * hit
      sa.collisionCooldown = sb.collisionCooldown = 0.32
    }
  }

  private timing(car: RaceCar, dt: number) {
    const state = this.states[car.id]
    const boundary = ((car.sectorTimes.length + 1) * this.track.length) / 3
    car.lapTime = this.world.time - state.lapStart
    if (car.distance < boundary) return
    const fraction = clamp((boundary - state.previous) / Math.max(1e-9, car.distance - state.previous))
    const crossing = this.world.time - (1 - fraction) * dt
    car.sectorTimes.push(crossing - state.sectorStart)
    state.sectorStart = crossing
    if (car.sector < 3) {
      car.sector++
      return
    }
    car.lapTimes.push(crossing - state.lapStart)
    state.lapStart = crossing
    if (car.lap === this.laps) {
      car.finishTime = crossing
      car.lapTime = car.lapTimes.at(-1)!
      car.distance = boundary
      car.boosting = car.braking = false
      car.throttle = car.brake = car.ersPower = 0
    } else {
      car.sector = 1
      car.lap++
      car.lapTime = this.world.time - crossing
    }
  }
}
