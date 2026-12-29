/** The order throughout is front left, front right, rear left, rear right. */
export type WheelValues = readonly [number, number, number, number]

/** Operating windows in °C. Peak grip and wear rate are relative to the medium tyre. */
export const tyreCompounds = Object.freeze({
  soft: Object.freeze({ minTemp: 75, maxTemp: 98, peak: 1.035, wearRate: 1.45 }),
  medium: Object.freeze({ minTemp: 82, maxTemp: 105, peak: 1, wearRate: 1 }),
  hard: Object.freeze({ minTemp: 88, maxTemp: 112, peak: 0.97, wearRate: 0.7 }),
})
export type TyreCompound = keyof typeof tyreCompounds

export function tyreStatus(
  temperature: number,
  compound: TyreCompound = "medium",
): "cold" | "optimal" | "hot" {
  finite(temperature, "temperature")
  if (!Object.hasOwn(tyreCompounds, compound)) throw new RangeError("Choose soft, medium or hard compound")
  const { minTemp, maxTemp } = tyreCompounds[compound]
  return temperature < minTemp ? "cold" : temperature > maxTemp ? "hot" : "optimal"
}

export interface TyreState {
  /** Normal load in newtons. */
  load: number
  /** Tread temperature in degrees Celsius. */
  temperature: number
  /** Fraction of tread consumed, from zero to one. */
  wear: number
  /** Grip multiplier at this temperature, wear and load. */
  grip: number
}

export interface VehicleSetup {
  compound?: TyreCompound
  /** Kilograms, including the driver. */
  mass?: number
  /** Fractions of static weight and aerodynamic load on the front axle. */
  frontWeight?: number
  frontAero?: number
  /** Distances in meters. */
  wheelbase?: number
  trackWidth?: number
  centerOfMassHeight?: number
  /** Peak tyre friction coefficient and downforce in N per (m/s)². */
  friction?: number
  downforceCoefficient?: number
  /** Temperatures in degrees Celsius. */
  startingTemperature?: number
  ambientTemperature?: number
}

export interface VehicleInput {
  /** Speed in m/s and requested tyre accelerations in m/s². Positive points forward and right. */
  speed: number
  longitudinal: number
  lateral: number
  /** Rise per meter traveled and cross-slope angle in radians, positive with the right edge higher. */
  grade?: number
  bank?: number
  /** Slipstream strength and fraction of travel on the verge, each from zero to one. */
  wake?: number
  surface?: number
  /** Kerb contact strength from zero to one at each wheel, or one value for all four. */
  kerb?: number | WheelValues
  tractionControl?: boolean
}

export interface VehicleForces {
  /** Actual accelerations in m/s² including gravity, before aerodynamic drag and rolling resistance. */
  longitudinal: number
  lateral: number
  /** Tyre contribution alone, in m/s². */
  tyreLongitudinal: number
  tyreLateral: number
  /** Maximum combined tyre acceleration in m/s². */
  gripLimit: number
  /** Combined demand served as a fraction of the grip limit. */
  gripUsed: number
  /** Excess slip and wheelspin, each from zero to one. */
  slip: number
  spin: number
}

const g = 9.81
const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v))
function finite(x: number, key: string) {
  if (!Number.isFinite(x)) throw new RangeError(key + " must be finite")
  return x
}
function fraction(x: number, key: string) {
  if (!Number.isFinite(x) || x < 0 || x > 1) throw new RangeError(key + " must be between zero and one")
  return x
}

/**
 * Four tyre contact patches for a rear-wheel-drive vehicle. Each step advances
 * load transfer, temperature and wear. The caller integrates the returned accelerations.
 */
export class VehicleDynamics {
  readonly setup: Readonly<Required<VehicleSetup>>
  readonly tyres: [TyreState, TyreState, TyreState, TyreState]
  downforce = 0
  gripUsed = 0
  kerb = 0
  roadFeedback = 0

  constructor({ compound = "medium", ...options }: VehicleSetup = {}) {
    if (!Object.hasOwn(tyreCompounds, compound)) throw new RangeError("Choose soft, medium or hard compound")
    const s = {
      mass: 805,
      frontWeight: 0.46,
      frontAero: 0.45,
      wheelbase: 3.514,
      trackWidth: 1.65,
      centerOfMassHeight: 0.29,
      friction: 2.06,
      downforceCoefficient: 1.82,
      startingTemperature: 83,
      ambientTemperature: 28,
      ...options,
    }
    for (const [key, value] of Object.entries(s)) finite(value, key)
    for (const key of ["mass", "wheelbase", "trackWidth", "friction"] as const)
      if (s[key] <= 0) throw new RangeError(key + " must be positive")
    if (s.centerOfMassHeight < 0 || s.downforceCoefficient < 0)
      throw new RangeError("Height and downforce must be nonnegative")
    if (s.frontWeight <= 0 || s.frontWeight >= 1)
      throw new RangeError("Choose a front weight fraction between zero and one")
    fraction(s.frontAero, "frontAero")
    this.setup = Object.freeze({ ...s, compound })
    const tyre = () => ({ load: 0, temperature: s.startingTemperature, wear: 0, grip: 1 })
    this.tyres = [tyre(), tyre(), tyre(), tyre()]
    this.resetLoads()
  }

  get temperature() {
    return (
      (this.tyres[0].temperature +
        this.tyres[1].temperature +
        this.tyres[2].temperature +
        this.tyres[3].temperature) /
      4
    )
  }

  get wear() {
    return (this.tyres[0].wear + this.tyres[1].wear + this.tyres[2].wear + this.tyres[3].wear) / 4
  }

  /** Settle the chassis at rest while retaining tyre heat and wear. */
  resetLoads() {
    this.downforce = this.gripUsed = this.kerb = this.roadFeedback = 0
    const weight = this.setup.mass * g
    this.distribute(weight, weight * this.setup.frontWeight, 0, 0)
  }

  private distribute(total: number, front: number, ax: number, ay: number) {
    const s = this.setup
    // Braking loads the front. In a right turn the outside (left) wheels carry more weight.
    const pitch = (s.mass * ax * s.centerOfMassHeight) / s.wheelbase
    const roll = (s.mass * ay * s.centerOfMassHeight) / s.trackWidth
    const frontLoad = clamp(front - pitch, 0, total)
    const left = clamp(0.5 + roll / total)
    this.tyres[0].load = frontLoad * left
    this.tyres[1].load = frontLoad * (1 - left)
    this.tyres[2].load = (total - frontLoad) * left
    this.tyres[3].load = (total - frontLoad) * (1 - left)
  }

  step(dt: number, input: VehicleInput): VehicleForces {
    if (!Number.isFinite(dt) || dt <= 0) throw new RangeError("Use positive finite seconds")
    const v = finite(input.speed, "speed")
    if (v < 0) throw new RangeError("Speed must be nonnegative")
    const x = finite(input.longitudinal, "longitudinal"),
      y = finite(input.lateral, "lateral")
    const grade = finite(input.grade ?? 0, "grade"),
      bank = finite(input.bank ?? 0, "bank")
    if (Math.abs(bank) >= Math.PI / 2) throw new RangeError("Use a bank angle within a quarter turn")
    const wake = fraction(input.wake ?? 0, "wake"),
      surface = fraction(input.surface ?? 0, "surface")
    const kerb = input.kerb ?? 0
    if (typeof kerb === "number") fraction(kerb, "kerb")
    else {
      if (kerb.length !== 4) throw new RangeError("Supply four kerb strengths")
      for (let i = 0; i < 4; i++) fraction(kerb[i], "kerb")
    }
    const s = this.setup
    const cosGrade = 1 / Math.hypot(1, grade)
    const compound = tyreCompounds[s.compound]
    const weight = s.mass * g * cosGrade * Math.cos(bank)
    this.downforce = s.downforceCoefficient * v * v * (1 - 0.26 * wake)
    const total = weight + this.downforce
    const front = weight * s.frontWeight + this.downforce * s.frontAero * (1 - 0.08 * wake)
    this.kerb = typeof kerb === "number" ? kerb : Math.max(...kerb)
    // Load sensitivity reduces the total grip of an unevenly loaded axle.
    // Previous contact loads keep the calculation explicit and deterministic.
    let grip = 0,
      rearGrip = 0,
      priorLoad = 0
    for (let i = 0; i < 4; i++) priorLoad += this.tyres[i].load
    for (let i = 0; i < 4; i++) {
      const t = this.tyres[i]
      const cold = clamp((compound.minTemp - t.temperature) / 60),
        hot = clamp((t.temperature - compound.maxTemp) / 40)
      const condition = 1 - 0.21 * cold * cold - 0.24 * hot * hot - 0.17 * t.wear - 0.1 * t.wear ** 4
      const bias = t.load / priorLoad
      const contact = typeof kerb === "number" ? kerb : kerb[i]
      t.grip = compound.peak * condition * (1 - 0.045 * (4 * bias - 1)) * (1 - 0.15 * contact)
      grip += t.grip * bias
      if (i >= 2) rearGrip += t.grip * 0.5
    }
    const mu = s.friction * (1 - 0.47 * surface)
    const limit = (mu * grip * total) / s.mass
    // A rear-driven car gains driven-axle load as it accelerates. Solve that reaction
    // against its own tractive force, leaving headroom for steering at the rear.
    const driven = mu * rearGrip * 0.88
    const corner = clamp(Math.abs(y) / limit)
    const traction =
      (driven * (total - front)) / s.mass / Math.max(0.3, 1 - (driven * s.centerOfMassHeight) / s.wheelbase)
    const driveLimit = Math.min(limit, traction * Math.sqrt(1 - 0.78 * corner * corner))
    const spin = input.tractionControl ? 0 : clamp((x - driveLimit) / Math.max(1, driveLimit))
    const ax = clamp(x, -limit, driveLimit) * (1 - 0.21 * spin)
    const available = Math.sqrt(Math.max(0, limit * limit - ax * ax))
    const ay = clamp(y, -available, available)
    this.gripUsed = clamp(Math.hypot(ax, ay) / limit)
    const slip = clamp(Math.hypot(Math.min(0, x - ax), y - ay) / Math.max(1, limit * 0.7)) * clamp(v / 15)
    this.distribute(total, front, ax, ay)
    // Rolling, cornering and sliding warm the contact patches. Airflow cools the tread.
    const distance = v * dt
    for (let i = 0; i < 4; i++) {
      const t = this.tyres[i]
      const load = (t.load * 4) / total
      const contact = typeof kerb === "number" ? kerb : kerb[i]
      const sliding = slip + (i >= 2 ? spin : 0)
      const work = (this.gripUsed ** 2 + 0.55 * contact + 1.15 * sliding) * load
      const heat = v * (0.006 + 0.02 * work)
      const cooling = (t.temperature - s.ambientTemperature) * (0.0035 + v * 0.00012)
      t.temperature = clamp(
        t.temperature + (heat - cooling) * dt,
        Math.min(s.ambientTemperature, s.startingTemperature),
        200,
      )
      t.wear = clamp(
        t.wear +
          distance *
            (0.0000018 + 0.000006 * work + 0.000017 * sliding) *
            compound.wearRate *
            (1 + clamp((t.temperature - compound.maxTemp - 1) / 35)),
      )
    }
    const vibration = clamp(v / 30) * clamp((0.018 * v) / 90 + 0.85 * this.kerb + 0.52 * surface + 0.2 * slip)
    this.roadFeedback += (vibration - this.roadFeedback) * (1 - Math.exp(-dt * 32))
    return {
      longitudinal: ax - g * grade * cosGrade,
      lateral: ay - g * Math.sin(bank) * cosGrade,
      tyreLongitudinal: ax,
      tyreLateral: ay,
      gripLimit: limit,
      gripUsed: this.gripUsed,
      slip,
      spin,
    }
  }
}
