import * as T from "three"

/** Periodic noise with mipmaps. Build it once so a sky costs a few texture reads per pixel. */
function cloudNoise() {
  const n = 256
  const data = new Uint8Array(n * n)
  let seed = 941
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    data[i] = seed >>> 24
  }
  const texture = new T.DataTexture(data, n, n, T.RedFormat)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

/** Camera-centred atmosphere with wind-blown clouds. The direction points toward the sun. */
export class DaylightSky {
  readonly mesh: T.Mesh<T.BoxGeometry, T.ShaderMaterial>
  private readonly noise = cloudNoise()
  private readonly uniforms = {
    wind: { value: 0 },
    sunDirection: { value: new T.Vector3(0.5, 0.8, -0.3).normalize() },
    horizon: { value: new T.Color(0xcbe0eb) },
    clouds: { value: this.noise },
    light: { value: 1 },
  }

  constructor() {
    const mat = new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: `
        varying vec3 ray;
        void main() {
          ray = position;
          vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
          gl_Position = clip.xyww;
        }`,
      fragmentShader: `
        varying vec3 ray;
        uniform sampler2D clouds;
        uniform vec3 sunDirection;
        uniform vec3 horizon;
        uniform float wind, light;

        float cloud(vec2 uv) {
          vec2 p = uv / 256.;
          mat2 turn = mat2(.8,.6,-.6,.8);
          float f = .46 * texture2D(clouds, p).r;
          p = turn * p * 2.1;
          f += .26 * texture2D(clouds, p).r;
          p = turn * p * 2.08;
          f += .15 * texture2D(clouds, p).r;
          p = turn * p * 2.05;
          f += .08 * texture2D(clouds, p).r;
          return f + .05 * texture2D(clouds, turn * p * 2.01).r;
        }

        void main() {
          vec3 d = normalize(ray);
          float e = max(0., d.y);
          float day = smoothstep(.08, .63, sunDirection.y);
          float forward = max(0., dot(sunDirection, d));
          vec3 skyTop = mix(vec3(.045,.076,.18), vec3(.026,.18,.44), day);
          vec3 mid = mix(vec3(.29,.28,.45), vec3(.096,.399,.752), day);
          vec3 col = mix(horizon, mix(mid, skyTop, smoothstep(.13,.82,e)), 1. - exp(-6.4*e));
          vec3 sun = mix(vec3(1.9,.61,.19), vec3(1.08,1.,.86), day);
          col += sun * (.38*pow(forward,7.) + .8*pow(forward,100.));
          vec2 p = 3.7*d.xz / (e + .071) + vec2(wind*.026, wind*.004);
          float density = cloud(p);
          float thickness = smoothstep(.52,.74,density) * smoothstep(.015,.19,e);
          vec3 shade = mix(vec3(.53,.40,.43), vec3(.58,.68,.81), day);
          float rim = clamp(1.1 - 2.65*(density-.48), 0., 1.);
          vec3 cloudColor = mix(shade, sun * 1.26, rim) + .42*pow(forward,12.)*sun;
          col = mix(col, cloudColor, thickness*.87);
          col += sun * (1.-thickness*.95) * (2.2*pow(forward,620.) + 12.*smoothstep(.99993,.99998,forward));
          col = mix(mix(horizon,vec3(.006,.013,.051),smoothstep(.0,.6,e)),col,light);
          gl_FragColor = vec4(col,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new T.Mesh(new T.BoxGeometry(2, 2, 2), mat)
    this.mesh.name = "Daylight sky"
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -100
  }
  setLight(direction: T.Vector3, horizon: T.Color, daylight = 1) {
    if (!Number.isFinite(direction.lengthSq()) || !direction.lengthSq() || !Number.isFinite(daylight))
      throw new RangeError("Supply a nonzero sun direction and a finite daylight fraction")
    this.uniforms.sunDirection.value.copy(direction).normalize()
    this.uniforms.horizon.value.copy(horizon)
    this.uniforms.light.value = T.MathUtils.clamp(daylight, 0, 1)
  }
  setTime(seconds: number) {
    if (!Number.isFinite(seconds)) throw new RangeError("Use a finite sky time")
    this.uniforms.wind.value = seconds
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.noise.dispose()
  }
}
