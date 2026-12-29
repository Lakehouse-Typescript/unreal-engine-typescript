import type { Circuit } from "../src/circuit.js"
import type { Race } from "../src/race.js"
import { drivers, grid } from "./graphics.js"
import { tyreCompounds, tyreStatus } from "../src/vehicle.js"
import { Radar } from "./radar.js"

export const el = (name: string) => document.getElementById(name)!
export const hex = (color: number) => "#" + color.toString(16).padStart(6, "0")
export function clock(seconds: number | null) {
  if (seconds === null) return "--:--.---"
  const ms = Math.round(seconds * 1000)
  return (
    Math.floor(ms / 60000) +
    ":" +
    String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
    "." +
    String(ms % 1000).padStart(3, "0")
  )
}

export function diagram(track: Circuit) {
  const points = Array.from({ length: 600 }, (_, i) => track.sample((track.length * i) / 600))
  // Orient the long axis of each route across the dash.
  const angle = track.name === "Monaco" ? 0.69 : 1.13
  function raw({ x, z }: { x: number; z: number }) {
    return [x * Math.cos(angle) - z * Math.sin(angle), x * Math.sin(angle) + z * Math.cos(angle)]
  }
  const xy = points.map(raw),
    x = xy.map((p) => p[0]),
    y = xy.map((p) => p[1])
  const left = Math.min(...x),
    top = Math.min(...y),
    width = Math.max(...x) - left,
    height = Math.max(...y) - top
  const scale = Math.min(98 / width, 52 / height)
  function pos(p: { x: number; z: number }) {
    const [u, v] = raw(p)
    return [50 + (u - left - width / 2) * scale, 27.5 + (v - top - height / 2) * scale]
  }
  const d =
    "M" +
    points
      .map((p) =>
        pos(p)
          .map((v) => v.toFixed(2))
          .join(","),
      )
      .join("L") +
    "Z"
  return { path: '<path d="' + d + '"/>', pos }
}
export class Timing {
  private dots: SVGCircleElement[]
  private map: ReturnType<typeof diagram>
  private radar = new Radar()
  private podiumUpdate = -1
  private lights: HTMLElement[] = []
  private bars = Array.from(document.querySelectorAll<HTMLElement>("#pedals i"))
  private tyres = ["FL", "FR", "RL", "RR"].map((label) => {
    const row = document.createElement("div")
    row.innerHTML = "<small>" + label + "</small><b></b><span></span>"
    return { row, temperature: row.querySelector("b")!, wear: row.querySelector("span")! }
  })
  constructor(readonly race: Race) {
    const compound = tyreCompounds[race.compound]
    el("tyreName").textContent = race.compound
    el("tyreRange").textContent = compound.minTemp + "–" + compound.maxTemp + " °C"
    el("tyreGrid").replaceChildren(...this.tyres.map((t) => t.row))
    this.map = diagram(race.track)
    el("map").innerHTML = this.map.path.repeat(2)
    this.dots = race.cars.map((c) => {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle")
      dot.setAttribute("r", c.id === 0 ? "2.65" : "1.63")
      dot.setAttribute("fill", c.id === 0 ? hex(grid[0]) : "#e2ebff")
      dot.setAttribute("stroke", c.id === 0 ? "white" : "#152738")
      dot.setAttribute("stroke-width", c.id === 0 ? "1" : ".62")
      el("map").append(dot)
      return dot
    })
    el("map").append(this.dots[0])
    el("ranking").replaceChildren()
    el("rev").replaceChildren()
    for (let i = 0; i < 15; i++) {
      const tick = document.createElement("i")
      tick.style.color = tick.style.background = i < 5 ? "#69f5a4" : i < 10 ? "#ff493c" : "#90b1ff"
      this.lights.push(tick)
      el("rev").append(tick)
    }
  }
  update(best: number | null, countdown: boolean) {
    const r = this.race,
      p = r.player
    const pct = (amount: number) => Math.round(100 * amount) + "%"
    if (!el("telemetry").hidden) {
      for (const [i, t] of p.tyres.entries()) {
        const { row, temperature, wear } = this.tyres[i]
        temperature.textContent = Math.round(t.temperature) + "°"
        wear.textContent = pct(t.wear)
        row.dataset.heat = tyreStatus(t.temperature, r.compound)
        row.style.setProperty("--load", pct(Math.min(1, t.load / 8500)))
      }
      el("gForce").textContent = Math.hypot(p.acceleration / 9.81, p.lateralG).toFixed(1) + " G"
      el("grip").textContent = "Grip used " + pct(p.gripUsed)
      el("gripTrack").firstElementChild!.setAttribute("style", "width:" + pct(p.gripUsed))
    }
    const kmh = Math.round(p.speed * 3.6)
    el("speed").textContent = String(kmh)
    el("clock").textContent = clock(p.lapTime)
    el("gear").textContent = String(p.gear)
    el("lap").textContent = "LAP  " + p.lap + " / " + r.laps
    el("best").textContent = "BEST   " + clock(best)
    this.lights.forEach((tick, i) => tick.classList.toggle("on", p.rpm >= 8000 + i * 302))
    this.bars[0].style.setProperty("--value", pct(p.brake))
    this.bars[1].style.setProperty("--value", pct(p.throttle))
    el("energy").textContent = pct(p.energy)
    el("charge").querySelector("i")!.style.width = pct(p.energy)
    el("charge").style.color = p.boosting ? "#ffe65b" : p.ersPower < 0 ? "#66ffa0" : ""
    el("sectors")
      .querySelectorAll("i")
      .forEach((el, i) => el.classList.toggle("on", i < p.sector - 1))
    for (const c of r.cars) {
      const [x, y] = this.map.pos(r.track.sample(c.distance))
      this.dots[c.id].setAttribute("cx", String(x))
      this.dots[c.id].setAttribute("cy", String(y))
    }
    if (r.time - this.podiumUpdate > 0.15) {
      this.podiumUpdate = r.time
      if (r.mode === "race") {
        const running = r.standings,
          index = running.indexOf(p)
        el("place").innerHTML = "P" + (index + 1) + " <span>/ " + r.cars.length + "</span>"
        const size = innerWidth <= 850 || innerHeight <= 560 ? 3 : 5
        const start = Math.max(0, Math.min(index - Math.floor(size / 2), running.length - size))
        el("ranking").innerHTML = running
          .slice(start, start + size)
          .map((c, i) => {
            const gap = r.interval(c)
            const time =
              c === p
                ? ""
                : countdown
                  ? ""
                  : c.finishTime !== null
                    ? "FIN"
                    : gap === null
                      ? (p.distance >= c.distance ? "+" : "") + Math.round(p.distance - c.distance) + " m"
                      : (gap >= 0 ? "+" : "") + gap.toFixed(2)
            return (
              '<li class="' +
              (c === p ? "you" : "") +
              '"><span>' +
              (i + start + 1) +
              '</span><i style="background:' +
              (c === p ? "white" : hex(grid[c.id])) +
              '"></i><span>' +
              drivers[c.id] +
              "</span><span>" +
              time +
              "</span></li>"
            )
          })
          .join("")
      } else el("place").innerHTML = "<span>TIME TRIAL</span>"
    }
    const warn = this.radar.sample(r)
    el("leftWarn").hidden = countdown || !warn.left
    el("rightWarn").hidden = countdown || !warn.right
    el("behindWarn").hidden = countdown || !warn.rear
    const approach = p.speed - r.targetSpeed(p.distance + p.speed * 0.42)
    const slow = approach > 1.5 && p.speed > 12
    const prompt = matchMedia("(pointer:coarse)").matches ? "Hold gas" : "Hold W or ↑ to accelerate"
    el("hint").textContent =
      countdown || (p.speed < 0.4 && r.time < 4)
        ? prompt
        : p.offTrack
          ? "Return to track"
          : p.speed < 1 && r.time > 5
            ? "Accelerate · R to recover"
            : slow
              ? r.assist
                ? "Brake assist"
                : "Brake  ·  " + Math.round(r.targetSpeed(p.distance + p.speed * 0.6) * 3.6) + " km/h"
              : p.boosting
                ? "ERS deploy"
                : p.slipstream > 0.32
                  ? "Slipstream"
                  : ""
    el("hint").style.backgroundColor = slow && !countdown ? "#df2519e6" : ""
  }
}
