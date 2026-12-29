import { engineAcoustics, rivalAcoustics, roadAcoustics, tunnelMix } from "../src/race-acoustics.js"
import type { Race, RaceCar } from "../src/race.js"

function level(ctx: BaseAudioContext, output: AudioNode, value = 0) {
  const gain = ctx.createGain()
  gain.gain.value = value
  gain.connect(output)
  return gain
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, q: number) {
  const node = ctx.createBiquadFilter()
  node.type = type
  node.frequency.value = frequency
  node.Q.value = q
  return node
}

// One 720-degree cycle. Unequal bank pressure leaves crank and half-order components
// below the firing frequency. A short pressure rise and a longer decay shape each pulse.
function exhaustWave(ctx: BaseAudioContext) {
  const real = new Float32Array(73),
    imag = new Float32Array(73)
  const pressures = [1, 0.74, 0.96, 0.81, 1.03, 0.7]
  for (let n = 1; n < real.length; n++) {
    const rolloff = Math.exp(-n / 36) / Math.hypot(1, n / 17)
    for (let i = 0; i < pressures.length; i++) {
      const angle = (2 * Math.PI * n * i) / 6 + Math.atan(n / 17)
      const pressure = (rolloff * pressures[i]) / 6
      real[n] += pressure * Math.cos(angle)
      imag[n] += pressure * Math.sin(angle)
    }
  }
  real[1] += 0.12
  imag[2] += 0.21
  real[3] += 0.33
  return ctx.createPeriodicWave(real, imag)
}

function mixer(ctx: BaseAudioContext) {
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -9
  limiter.knee.value = 8
  limiter.ratio.value = 6
  limiter.release.value = 0.09
  // Leave headroom for simultaneous pass-bys and the independently mixed radio.
  limiter.connect(level(ctx, ctx.destination, 0.6))
  const master = level(ctx, limiter)
  const ear = filter(ctx, "lowpass", 9000, 0)
  ear.connect(master)
  const scene = level(ctx, ear, 1)
  const tunnel = level(ctx, ear)
  // Two unequal reflections, damped on each return to the wall.
  for (const [seconds, side] of [
    [0.034, -0.76],
    [0.063, 0.76],
  ]) {
    const delay = ctx.createDelay(0.1)
    delay.delayTime.value = seconds
    const wall = filter(ctx, "lowpass", 3300, -3)
    const pan = ctx.createStereoPanner()
    pan.pan.value = side
    scene.connect(delay).connect(wall).connect(pan).connect(tunnel)
    wall.connect(level(ctx, delay, 0.37))
  }

  const wave = exhaustWave(ctx)
  function engine(output: AudioNode) {
    const pulse = ctx.createOscillator()
    pulse.setPeriodicWave(wave)
    pulse.frequency.value = 4300 / 120
    const exhaust = filter(ctx, "lowpass", 1400, 1)
    const power = level(ctx, output)
    pulse.connect(exhaust).connect(power)
    pulse.start()
    return { pulse, exhaust, power }
  }
  const ignition = level(ctx, scene, 1)
  // Pulse the ignition cut at audio rate so it still flutters on a slow display.
  const cut = ctx.createOscillator(),
    depth = ctx.createGain()
  cut.frequency.value = 19
  depth.gain.value = 0
  cut.connect(depth).connect(ignition.gain)
  cut.start()
  const clutch = level(ctx, ignition, 1)
  const motor = engine(clutch)
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const noise = ctx.createBufferSource()
  noise.buffer = buffer
  noise.loop = true
  noise.start()
  // Low-rate combustion jitter keeps pitch motion continuous between physics frames.
  const jitter = ctx.createGain()
  jitter.gain.value = 146
  noise
    .connect(filter(ctx, "lowpass", 72, -3))
    .connect(jitter)
    .connect(motor.pulse.detune)

  function noiseBand(output: AudioNode, hz: number, q: number) {
    const band = filter(ctx, "bandpass", hz, q)
    const gain = level(ctx, output)
    noise.connect(band).connect(gain)
    return { hz: band.frequency, amount: gain.gain }
  }
  const rasp = noiseBand(clutch, 1800, 0.7)
  const wind = noiseBand(scene, 510, 0.52)
  const road = noiseBand(scene, 145, 0.72)
  const tires = noiseBand(scene, 1150, 5)
  function oscillator(output: AudioNode, type: OscillatorType) {
    const osc = ctx.createOscillator()
    const amp = level(ctx, output)
    osc.type = type
    osc.connect(amp)
    osc.start()
    return { hz: osc.frequency, amount: amp.gain }
  }
  const turbo = oscillator(scene, "sine")
  const axle = ctx.createStereoPanner()
  axle.connect(scene)
  const kerb = oscillator(axle, "triangle")
  const rivals = new Map<number, ReturnType<typeof engine> & { pan: StereoPannerNode }>()
  function rival(id: number) {
    let voice = rivals.get(id)
    if (!voice) {
      const pan = ctx.createStereoPanner()
      pan.connect(scene)
      voice = { ...engine(pan), pan }
      // Break phase lock on the grid while keeping each car's pitch stable.
      voice.pulse.detune.value = 8 * Math.sin(2.4 * id)
      rivals.set(id, voice)
    }
    return voice
  }

  function burst(hz: number, amount: number, duration: number) {
    const t = ctx.currentTime
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const amp = level(ctx, scene)
    const band = filter(ctx, "bandpass", hz, 0.8)
    source.connect(band).connect(amp)
    band.frequency.setValueAtTime(hz, t)
    band.frequency.exponentialRampToValueAtTime(hz * 0.42, t + duration)
    amp.gain.setValueAtTime(0, t)
    amp.gain.linearRampToValueAtTime(amount, t + 0.002)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    source.start(t, Math.random(), duration)
  }

  let previous: RaceCar | undefined
  let gear = 0,
    throttle = 0,
    impact = 0
  function update(race: Race | undefined, view: number, volume: number) {
    const t = ctx.currentTime
    const smooth = (param: AudioParam, to: number, lag = 0.031) => param.setTargetAtTime(to, t, lag)
    if (!race && !previous) return
    smooth(master.gain, race ? volume : 0, 0.012)
    if (!race) {
      previous = undefined
      return
    }
    const car = race.player
    const drive = engineAcoustics(car)
    const wheels = roadAcoustics(car)
    const inside = view === 2
    smooth(ear.frequency, inside ? 2650 : view === 1 ? 5400 : 9100, 0.09)
    smooth(
      tunnel.gain,
      race.track.layout === "monaco" ? 0.045 + 0.39 * tunnelMix(race.track, car.distance) : 0,
      0.07,
    )
    smooth(ignition.gain, 1 - 0.39 * drive.limiter, 0.01)
    smooth(depth.gain, 0.39 * drive.limiter, 0.01)
    if (previous !== car) motor.pulse.frequency.setValueAtTime(drive.cycleHz, t)
    else smooth(motor.pulse.frequency, drive.cycleHz, 0.017)
    smooth(motor.exhaust.frequency, drive.exhaustHz)
    smooth(motor.power.gain, 0.34 + 0.52 * drive.load)
    smooth(rasp.hz, 1120 + 3.5 * drive.firingHz)
    smooth(rasp.amount, 0.018 + 0.125 * drive.load)
    smooth(turbo.hz, drive.whineHz, 0.18)
    smooth(turbo.amount, drive.whine * (inside ? 0.046 : 0.027), 0.12)
    smooth(wind.amount, wheels.wind * (inside ? 0.29 : 0.52), 0.095)
    smooth(road.amount, wheels.road * 0.88, 0.044)
    smooth(tires.hz, 1520 - 575 * wheels.skid)
    smooth(tires.amount, 0.82 * wheels.skid, 0.035)
    smooth(kerb.hz, wheels.kerbHz, 0.012)
    smooth(kerb.amount, 0.21 * wheels.kerb, 0.014)
    smooth(axle.pan, wheels.pan)

    if (previous === car) {
      if (car.gear !== gear) {
        const up = car.gear > gear
        // An upshift cuts torque. A downshift briefly blips the engine to match wheel speed.
        clutch.gain.cancelScheduledValues(t)
        clutch.gain.setValueAtTime(1, t)
        clutch.gain.linearRampToValueAtTime(up ? 0.12 : 1.55, t + 0.006)
        clutch.gain.linearRampToValueAtTime(1, t + (up ? 0.076 : 0.108))
        burst(up ? 820 : 480, 0.32, 0.085)
      }
      if (throttle > 0.65 && car.throttle < 0.2 && car.rpm > 7600) burst(4100, 0.14, 0.21)
      if (car.impact - impact > 0.15) {
        burst(185, 0.95 * car.impact, 0.31)
        burst(2800, 0.41 * car.impact, 0.13)
      }
    }
    previous = car
    gear = car.gear
    throttle = car.throttle
    impact = car.impact
    for (const other of race.cars) {
      if (other === car) continue
      const spatial = rivalAcoustics(car, other)
      if (spatial.gain === 0 && !rivals.has(other.id)) continue
      const v = rival(other.id)
      smooth(v.power.gain, spatial.gain * (0.12 + 0.36 * other.throttle), 0.042)
      if (!spatial.gain) continue
      const sound = engineAcoustics(other)
      smooth(v.pulse.frequency, sound.cycleHz * spatial.doppler, 0.022)
      smooth(v.exhaust.frequency, sound.exhaustHz / (1 + spatial.distance * 0.022))
      smooth(v.pan.pan, spatial.pan, 0.027)
    }
    // Voices survive a restart, including a change from a grid race to a solo lap.
    for (const [id, v] of rivals) if (!race.cars[id]) smooth(v.power.gain, 0, 0.01)
  }
  return { update, master }
}

export class EngineAudio {
  private ctx?: AudioContext
  private rig?: ReturnType<typeof mixer>
  muted = false
  volume = 0.7
  start() {
    if (this.muted || !window.AudioContext) return
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.rig = mixer(this.ctx)
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {})
  }
  tone(hz: number, length = 0.1) {
    if (!this.ctx || !this.rig || this.muted) return
    const ctx = this.ctx,
      t = ctx.currentTime
    const osc = ctx.createOscillator(),
      amp = level(ctx, this.rig.master)
    osc.frequency.value = hz
    amp.gain.setValueAtTime(0, t)
    amp.gain.linearRampToValueAtTime(0.165, t + 0.004)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length)
    osc.connect(amp)
    osc.start()
    osc.stop(t + length)
  }
  update(race?: Race, view = 0) {
    this.rig?.update(this.muted ? undefined : race, view, this.volume)
  }
}
