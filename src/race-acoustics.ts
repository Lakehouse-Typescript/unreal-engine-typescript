import type { Circuit } from "./circuit.js"
import type { RaceCar } from "./race.js"

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const radians = Math.PI / 180
const soundSpeed = 343

/** A four-stroke V6 has six pressure pulses per two crankshaft turns. */
export function engineAcoustics(car: Pick<RaceCar, "rpm" | "throttle" | "brake" | "ersPower">) {
  const cycleHz = Math.max(0, car.rpm) / 120
  const firingHz = 6 * cycleHz
  const load = clamp(car.throttle) * (1 - clamp(car.brake))
  const electric = clamp(Math.abs(car.ersPower) / 350)
  return {
    cycleHz,
    firingHz,
    load,
    // An open throttle admits more upper exhaust harmonics. The motor also sings under regeneration.
    exhaustHz: 780 + firingHz * (1.5 + 4.2 * load),
    whineHz: 530 + 1.85 * firingHz + 540 * load,
    whine: 0.42 * load + 0.58 * electric,
    limiter: load * clamp((car.rpm - 12650) / 300),
  }
}

/** Rolling and wind levels, plus the repetition rate of raised ribs passing under a tire. */
export function roadAcoustics(
  car: Pick<RaceCar, "speed" | "skid" | "slipstream" | "offset" | "kerb" | "roadFeedback">,
) {
  const speed = Math.max(0, car.speed)
  const moving = clamp(speed / 6)
  const airflow = clamp(speed / 95)
  return {
    wind: airflow ** 1.65 * (1 - 0.26 * clamp(car.slipstream)),
    road: moving * (0.32 * airflow + 0.68 * clamp(car.roadFeedback)),
    skid: moving * clamp(car.skid),
    kerb: moving * clamp(car.kerb),
    kerbHz: speed / 0.42,
    pan: 0.62 * Math.sign(car.offset),
  }
}

type Emitter = { speed: number; actor: { location: readonly [number, number, number]; yaw: number } }

/** World positions in centimeters, yaw in degrees, speeds in m/s. Pan is positive to the right. */
export function rivalAcoustics(listener: Emitter, source: Emitter) {
  const x = (source.actor.location[0] - listener.actor.location[0]) / 100
  const y = (source.actor.location[1] - listener.actor.location[1]) / 100
  const z = (source.actor.location[2] - listener.actor.location[2]) / 100
  const distance = Math.hypot(x, y, z)
  const heading = listener.actor.yaw * radians
  const bearing = source.actor.yaw * radians
  const cos = Math.cos(heading),
    sin = Math.sin(heading)
  // Project both velocities onto the line of sight. A convoy at equal speed has no pitch shift.
  const span = Math.max(0.1, distance)
  const listenerToward = (x * cos + y * sin) / span
  const sourceAway = (x * Math.cos(bearing) + y * Math.sin(bearing)) / span
  const doppler = (soundSpeed + listenerToward * listener.speed) / (soundSpeed + sourceAway * source.speed)
  const range = clamp((90 - distance) / 32)
  return {
    distance,
    doppler,
    pan: (y * cos - x * sin) / Math.hypot(1.6, distance),
    // More exhaust reaches a following car. Fade before dropping a distant voice.
    gain: (range * (0.83 + 0.17 * sourceAway)) / Math.hypot(1, distance / 6),
  }
}

/** Blend tunnel reflections over the two portals, including on subsequent laps. */
export function tunnelMix(track: Pick<Circuit, "layout" | "length">, distance: number) {
  if (track.layout !== "monaco") return 0
  const s = ((distance % track.length) + track.length) % track.length
  const t = clamp(Math.min(s - 1482, 1808 - s) / 16)
  return t * t * (3 - 2 * t)
}
