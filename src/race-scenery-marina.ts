import * as T from "three"
import { Batch, type Point } from "./race-scenery-mesh.js"

const white = 0xe6edf1,
  blue = 0x16334a,
  glass = 0x19475d,
  silver = 0xb0c8ca,
  teak = 0xde9e63,
  sea = -0.7

function water() {
  const material = new T.ShaderMaterial({
    fog: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), seconds: { value: 0 } },
    vertexShader: `
      varying vec2 sea;
      #include <fog_pars_vertex>
      void main(){
        sea=(modelMatrix*vec4(position,1.)).xz;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float seconds;
      varying vec2 sea;
      #include <fog_pars_fragment>
      float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(0.06711,0.00584))));}
      void main(){
        vec2 p=sea;
        float depth=smoothstep(100.,340.,p.x);
        float t=seconds*.8;
        float range=length(p-cameraPosition.xz);
        vec2 drift=p+vec2(.17*sin(.52*p.y+t)+t*.36,.53*cos(.48*p.x-t));
        vec2 uv=drift*vec2(2.25,.45);
        float seed=hash(floor(uv));
        vec2 cell=abs(fract(uv)-.5);
        float swell=sin(drift.x*3.1+sin(.78*drift.y+t)+sin(1.23*drift.x-t))*.5+.5;
        float sparkle=(1.-smoothstep(.04,.15,cell.x+.36*cell.y))*smoothstep(.77,.98,seed)*(.7+.3*cos(seed*100.+t*3.));
        vec3 shallow=vec3(.014,.54,.53), deep=vec3(.006,.19,.35);
        vec3 color=mix(shallow,deep,depth)*(.84+.19*swell+.11*seed);
        color+=vec3(.74,.94,1.)*sparkle*(1.-smoothstep(85.,245.,range));
        color=mix(color,vec3(.30,.65,.77),.32*smoothstep(42.,190.,range));
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  const sheet = new T.Mesh(new T.PlaneGeometry(1300, 2450), material)
  sheet.renderOrder = -99
  material.depthWrite = false
  sheet.rotation.x = -Math.PI / 2
  sheet.position.set(745, sea, 0)
  sheet.name = "Ligurian Sea"
  return sheet
}

// Cross sections widen from a swim platform to the beam, then narrow to a raised prow.
function yacht(b: Batch, accent: number, flag: number, large: boolean) {
  const sections = [
    [-22, 3.4, 0],
    [-18, 4.3, 0],
    [-10, 4.6, 0],
    [4, 4.55, 0.15],
    [13.5, 3.7, 0.41],
    [19, 2.25, 0.86],
    [23, 0.07, 1.6],
  ]
  for (const s of [-1, 1]) {
    const at = (i: number, h: number, r = 1): Point => {
      const [z, w, lift] = sections[i]
      return [w * s * r, h + lift * Math.max(0, h / 2.5), z]
    }
    for (let i = 1; i < sections.length; i++) {
      for (const [y, h, c, r, u] of [
        [-0.36, 0.28, blue, 0.81, 0.89],
        [0.28, 0.53, white, 0.89, 0.935],
        [0.53, 2.47, accent, 0.935, 1],
        [2.47, 2.64, white, 1, 1.015],
      ]) {
        b.quad(at(i - 1, y, r), at(i, y, r), at(i, h, u), at(i - 1, h, u), c)
      }
      b.quad(at(i - 1, 2.64, 0), at(i, 2.64, 0), at(i, 2.64), at(i - 1, 2.64), teak)
      b.pole(at(i - 1, 3.38), at(i, 3.38), 0.048, white)
      b.pole(at(i, 2.56), at(i, 3.4), 0.055, silver)
      if (i < 5) {
        for (const f of [0.25, 0.5, 0.75]) {
          const mid = (h: number): Point => {
            const a = at(i - 1, h),
              e = at(i, h)
            return [a[0] + (e[0] - a[0]) * f, a[1] + (e[1] - a[1]) * f, a[2] + (e[2] - a[2]) * f]
          }
          b.pole(mid(2.58), mid(3.36), 0.035, silver)
        }
      }
    }
    for (let i = 0; i < 7; i++) {
      const z = -12 + i * 2.83
      b.box(s * (4.42 - Math.max(z - 3, 0) * 0.095), 1.84, z, 0.19, 0.42, 1.58, blue)
    }
    for (let i = 0; i < 4; i++) {
      const z = -15 + i * 7.2
      b.pole([s * 4.57, 2.95, z], [s * 4.63, 1.21, z], 0.09, blue)
      b.pole([s * 4.63, 1.21, z], [s * 4.68, 0.44, z], 0.25, blue, 0.27, 6)
    }
  }
  b.box(0, 1.31, -21.75, 6.85, 2.58, 0.54, accent)
  for (let i = 0; i < 5; i++)
    b.box(0, 0.54 + i * 0.46, -23 + i * 0.33, 6.47, 0.35, 0.89, i === 0 ? teak : white)
  // Long smoked-glass ribbons, raked windshields and white overhanging flybridges.
  const tiers = large ? 3 : 2
  for (let j = 0; j < tiers; j++) {
    const base = 2.69 + j * 2.31,
      w = 3.65 - j * 0.51,
      rear = -16 + j * 4.9,
      front = 12.6 - j * 3.3
    const depth = front - rear
    b.box(0, base + 0.44, (front + rear) * 0.5, w * 2, 0.9, depth, white)
    b.box(0, base + 1.42, (front + rear) * 0.5 - 1.02, w * 2 - 0.11, 1.6, depth - 2.05, glass)
    for (const s of [-1, 1]) {
      const x = s * w
      b.quad(
        [x, base + 0.58, front],
        [x, base + 0.58, front - 2.45],
        [x, base + 2.23, front - 2.45],
        [x, base + 2.23, front - 2.13],
        glass,
      )
      b.pole([x, base + 0.61, front + 0.06], [x, base + 2.2, front - 2.08], 0.16, white)
      b.box(x, base + 0.67, front - depth * 0.5, 0.15, 0.24, depth, white)
      for (let i = 0; i < depth - 2.8; i += 2.9) b.box(x, base + 1.45, rear + i, 0.09, 1.58, 0.1, blue)
      b.pole([x, base + 0.59, rear - 0.1], [x, base + 2.26, rear + 2.35], 0.35, white)
      b.pole([x, base + 0.67, rear + 2.1], [x, base + 2.25, rear + 4.5], 0.22, white)
      b.pole([x, base, rear - 3.25], [x, base + 2.27, rear - 1.97], 0.15, silver)
    }
    b.quad(
      [-w, base + 0.62, front],
      [w, base + 0.62, front],
      [w, base + 2.28, front - 2.1],
      [-w, base + 2.28, front - 2.1],
      glass,
    )
    b.box(0, base + 2.23, (rear + front) * 0.5 - 2.32, 2 * w + 0.85, 0.29, depth + 1.84, white)
    b.box(0, base + 2.01, (rear + front) * 0.5 - 2.32, 2 * w + 0.7, 0.118, depth + 1.7, blue)
  }
  const upper = 2.69 + 2.31 * tiers
  b.box(0, upper + 0.36, -1.6, 4.8, 0.72, 6.3, white)
  b.pole([0, upper, -2.7], [0, upper + 3.1, -4.54], 0.73, white, 0.44, 6)
  b.pole([0, upper + 2.4, -4.4], [0, upper + 5.28, -5.6], 0.135, silver, 0.045)
  b.box(0, upper + 2.93, -4.25, 6, 0.22, 0.92, white)
  for (const s of [-1, 1]) {
    b.stone(s * 1.98, upper + 3.53, -4.3, 0.67, 0.71, 0.67, white)
    b.pole([s * 1.83, upper + 2.86, -4], [s * 1.83, upper + 4.86, -4.5], 0.043, white)
    b.box(s * 1.25, 3.01, 15, 1.87, 0.34, 3.1, flag)
  }
  b.pole([0, 2.43, -21.3], [0, 5.89, -22], 0.073, silver)
  b.quad([0, 5.9, -22], [-0.32, 5.81, -24.6], [-0.33, 4.52, -24.6], [0, 4.6, -21.82], flag)
  b.quad([0, 5.54, -22.01], [-0.33, 5.45, -24.61], [-0.33, 5.11, -24.61], [0, 5.2, -21.99], white)
}

function sailboat(b: Batch, color: number) {
  b.box(0, 0.37, 0, 2.8, 0.86, 8.2, white)
  b.box(0, 0.94, -0.3, 2.21, 0.51, 4, blue)
  for (const s of [-1, 1]) {
    b.quad([s * 1.42, 0, 4], [0, 0, 7], [0, 1.21, 7], [s * 1.42, 0.81, 4], white)
    b.triangle([0, 1.4, 0], [s * 0.82, 1.78, 5.72], [0, 10.5, 0.27], white)
  }
  b.pole([0, 0.62, 0], [0, 13.6, 0], 0.083, white)
  b.triangle([0, 1.56, 0], [0, 13.52, 0], [0.5, 1.56, -5.7], 0xfff8dd)
  b.triangle([0, 5.7, 0.01], [0, 10, 0.01], [0.34, 5.7, -3.73], color)
  b.pole([0, 1.51, 0], [0.52, 1.51, -5.71], 0.09, blue)
}

export function addMarina(root: T.Group, material: T.Material, random: () => number) {
  const seaSurface = water()
  root.add(seaSurface)
  const boats = new T.Group()
  boats.name = "Yacht basin"
  root.add(boats)
  const dock = new Batch()
  dock.pose(95, 0, 0)
  dock.box(12.85, -0.63, 11, 4.3, 1.13, 338, 0xc8bca6)
  dock.box(14.75, 0.04, 11, 0.51, 0.2, 338, 0xf3e1bd)
  for (let z = -155; z <= 177; z += 6) {
    dock.box(15.1, -0.3, z, 0.36, 0.79, 0.42, 0x25333c)
    dock.box(14.1, 0.2, z, 0.42, 0.46, 0.42, blue)
    dock.box(14.1, 0.49, z, 0.59, 0.15, 0.54, 0xffb42f)
  }
  for (const [z, length] of [
    [-158, 265],
    [-87, 65],
    [-38, 43],
    [37, 89],
    [101, 56],
    [165, 63],
  ]) {
    dock.box(15 + length / 2, -0.44, z, length, 0.37, 2.51, 0x72543d)
    dock.box(15 + length / 2, -0.22, z, length, 0.12, 2.6, teak)
    for (let x = 17; x < 15 + length; x += 5)
      for (const side of [-1, 1]) {
        dock.box(x, -0.42, z + side * 1.16, 0.26, 1.73, 0.28, 0x405360)
        dock.box(x, 0.46, z + side * 1.16, 0.29, 0.21, 0.31, white)
      }
  }
  dock.box(147, -0.52, -161, 265, 1.08, 5, 0xc8bca6)
  dock.box(147, 0.06, -158.7, 265, 0.2, 0.55, white)
  dock.add(root, "Quay and piers", material)
  const fleet = new Batch()
  const ships = [
    [40, 1, 0.18, 1.12],
    [75, 3, -0.12, 1.25],
    [28, -61, -0.05, 0.8],
    [50, -61, 0.13, 0.78],
    [31, 68, -0.12, 1.31],
    [58, 68, 0.11, 1.13],
    [80, 70, -0.11, 0.95],
    [36, 134, 0.24, 1.15],
    [58, 134, -0.14, 0.99],
    [90, -118, -0.13, 1.36],
    [109, -120, 0.09, 1.29],
    [134, -122, -0.13, 1.21],
    [161, -121, 0.17, 1.2],
    [184, -119, 0.08, 1.12],
    [208, -119, -0.13, 1.24],
    [238, -122, 0.09, 1.11],
    [30, -122, 0.12, 1.21],
    [58, -122, -0.17, 1.16],
  ]
  for (const [i, [x, z, yaw, k]] of ships.entries()) {
    fleet.pose(x + 95, sea, z, yaw, k)
    yacht(fleet, [white, blue, 0xe1e8e6, 0x36546b][i % 4], [0xf65a37, 0x2f83aa, 0xffaf23][i % 3], i % 3 === 1)
    if (i % 4 === 3) fleet.add(boats, "Sun deck", material, true)
  }
  fleet.add(boats, "Yacht club", material, true)
  const sails = new Batch()
  for (let i = 0; i < 29; i++) {
    const x = 189 + random() * 276,
      z = -88 + i * 9.12 + random() * 6
    if (x * 0.5 + z * 0.866 > 342) continue
    sails.pose(x, sea, z, (random() - 0.5) * 1.66, 0.8 + random() * 0.82)
    sailboat(sails, [0x228fbf, 0xfd7865, 0xfab449][i % 3])
  }
  sails.add(boats, "Regatta", material)
  return (seconds: number) => {
    seaSurface.material.uniforms.seconds.value = seconds
    boats.position.y = 0.038 * Math.sin(seconds * 0.96)
  }
}
