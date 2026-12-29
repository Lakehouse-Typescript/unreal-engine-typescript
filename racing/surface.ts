import * as T from "three"
import type { Circuit } from "../src/circuit.js"
import { tunnelMix } from "../src/race-acoustics.js"
import { road } from "./track.js"

/** Smooth the bend over a car's approach so the rubber sweeps from the outside into each apex. */
function racingLine(track: Circuit) {
  const n = track.sections,
    ds = track.length / n
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = track.sample(i * ds - 14).heading,
      b = track.sample(i * ds + 14).heading
    curve[i] = Math.atan2(Math.sin(b - a), Math.cos(b - a)) / 28
  }
  const points = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    const ahead = curve[(i + 18) % n],
      behind = curve[(i + n - 14) % n]
    const side = curve[i] * 55 - ahead * 30 - behind * 21
    points[i * 2] = Math.tanh(side) * (track.halfWidth - 2.18)
    points[i * 2 + 1] = Math.min(1, 31 * Math.abs(ahead) + 19 * Math.abs(curve[i]))
  }
  return points
}

export function surfacedRoad(track: Circuit) {
  const group = road(track)
  const asphalt = group.getObjectByName("Asphalt") as T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>
  const paint = group.getObjectByName("Paint") as T.Mesh<T.BufferGeometry, T.Material>
  paint.geometry.computeVertexNormals()
  paint.material.dispose()
  paint.material = new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true })
  paint.receiveShadow = true

  const roadWidth = track.barrier * 2 + 1
  const { uv } = asphalt.geometry.attributes
  const path = racingLine(track)
  const line = new Float32Array(uv.count * 4)
  for (let i = 0; i < uv.count; i++) {
    const s = uv.getY(i) * 16
    const index = Math.round((s * track.sections) / track.length) % track.sections
    line[i * 4] = (uv.getX(i) - 0.5) * roadWidth
    line[i * 4 + 1] = path[index * 2]
    line[i * 4 + 2] = path[index * 2 + 1]
    line[i * 4 + 3] = tunnelMix(track, s)
  }
  asphalt.geometry.setAttribute("racingLine", new T.BufferAttribute(line, 4))
  const map = asphalt.material.map
  asphalt.material.dispose()
  const material = new T.MeshPhongMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    map,
    specular: 0x363439,
    shininess: 19,
    bumpMap: map,
    bumpScale: 0.0014,
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.edge = { value: track.halfWidth }
    shader.vertexShader =
      "attribute vec4 racingLine; varying vec4 trackLine;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntrackLine = racingLine;",
      )
    shader.fragmentShader =
      "varying vec4 trackLine; uniform float edge;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
        #include <map_fragment>
        float trackX = trackLine.x;
        float offset = abs(trackX - trackLine.y);
        float polish = 1. - smoothstep(.3, 2.28, offset);
        float marks = 1. - smoothstep(.04, .64, abs(offset - .815));
        float rubber = (.19 * polish + .18 * marks) * (.28 + .72*trackLine.z);
        float dust = smoothstep(edge - 1.05, edge, abs(trackX));
        diffuseColor.rgb *= (1. - rubber) * (1. - .18 * dust);
        diffuseColor.rgb += vec3(.0045,.0034,.0027) * dust;
        // Light pools below the two strips of lamps inside the Monaco tunnel.
        float lane = abs(trackX) - 4.;
        float lamps = .37 + .31 * exp(-.24 * lane * lane);
        float rib = .88 + .12 * cos(8.21 * vMapUv.y);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(.91,.86,.78) * lamps * rib * trackLine.w;
      `,
      )
  }
  ;(asphalt as T.Mesh).material = material
  return group
}
