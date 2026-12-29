const spacing = 5
interface Stop {
  distance: number
  arrival: number
  departure: number
}

/** A fixed number of timing gates along the full race distance, including all laps. */
export class CrossingTimes {
  private readonly gates: Float64Array
  private readonly stops = new Map<number, Stop[]>()
  private arrival = 0
  distance: number

  constructor(start: number, finish: number) {
    this.distance = start
    this.gates = new Float64Array(Math.floor(finish / spacing) + 1).fill(-1)
    if (start === 0) this.gates[0] = 0
  }

  get started() {
    return this.gates[0] >= 0
  }

  record(from: number, to: number, startTime: number, endTime: number) {
    if (to <= from || to < 0) return
    // Keep stationary time at the stop instead of spreading it backward over the
    // whole segment. Coalesce queue movements within 25 cm to bound each list.
    if (this.started && from === this.distance && startTime - this.arrival > 1e-8) {
      const key = Math.floor(from / spacing)
      const stops = this.stops.get(key) ?? []
      const last = stops.at(-1)
      if (last && from - last.distance < 0.25) last.departure = startTime
      else stops.push({ distance: from, arrival: this.arrival, departure: startTime })
      this.stops.set(key, stops)
    }
    const first = Math.max(0, Math.floor(from / spacing) + 1)
    for (let i = first; i < this.gates.length && i * spacing <= to; i++) {
      const fraction = (i * spacing - from) / (to - from)
      this.gates[i] = startTime + fraction * (endTime - startTime)
    }
    this.distance = to
    this.arrival = endTime
  }

  /** Interpolate between measured gates, using the most recent moving tick for a partial segment. */
  at(distance: number): number | null {
    if (!this.started || distance < 0 || distance > this.distance) return null
    const i = Math.floor(distance / spacing)
    let start = this.gates[i],
      from = i * spacing
    if (!(start >= 0)) return null
    if (distance === from) return start
    const next = this.gates[i + 1]
    let to = (i + 1) * spacing,
      end = next
    if (to > this.distance) {
      to = this.distance
      end = this.arrival
    }
    if (!(end >= 0)) return null
    for (const stop of this.stops.get(i) ?? []) {
      if (distance <= stop.distance) {
        to = stop.distance
        end = stop.arrival
        break
      }
      from = stop.distance
      start = stop.departure
    }
    return start + (end - start) * ((distance - from) / (to - from))
  }
}
