import { createLevel, place, randomSource, type Kind, type Level } from "./level.js"

/** Generate the village from a seed. Landmarks retain their IDs across variations. */
export function village(seed = 19): Level {
  const level = createLevel("Pinevale")
  level.seed = seed
  level.landscape = "meadow"
  const random = randomSource(seed)
  // Lay out the square in map coordinates, with north at the top.
  function prop(kind: Kind, east: number, south: number, angle = 0, scale = 1, variant = 0, name?: string) {
    return place(level, kind, {
      location: [Math.round(-south * 100) || 0, Math.round(east * 100) || 0, 0],
      yaw: 180 - angle,
      scale: Math.round(scale * 100) / 100,
      variant,
      ...(name ? { name } : {}),
    })
  }
  prop("fountain", 0, 0, 0, 1, 0, "Village Fountain")
  prop("tower", -3.9, -9.7, 10)
  prop("cottage", -8, -3.4, 58, 1, 0, "Baker's Cottage")
  prop("cottage", 5.2, -8.5, -20, 1.08, 2, "The Blue Inn")
  prop("cottage", 10.5, -1.4, -66, 0.98, 1, "Mill House")
  prop("cottage", -11, 5.5, 112, 0.95, 2, "West Cottage")
  prop("cottage", 13, 7, -112, 1, 3, "Orchard House")
  prop("stall", 5.7, 4.7, -119, 1, 0, "Fruit Stand")
  prop("stall", -5.7, 2.5, 70, 1, 1, "Flower Market")
  for (const [x, z, angle] of [
    [-4.3, 7.7, 18],
    [4.6, 8.2, -12],
    [-7.25, 8.65, 18],
    [7.6, 8.85, -12],
    [-12, -8, 46],
    [10, -8, -28],
    [1, -13.5, 0],
  ])
    prop("fence", x, z, angle)
  for (const [x, z] of [
    [-2.55, 5.7],
    [2.55, 5.7],
    [-4, -3.5],
    [3.8, -3.8],
    [-1.8, 10.8],
    [1.8, 10.8],
  ])
    prop("lantern", x, z)
  for (const [x, z, s] of [
    [-7, 6, 1.06],
    [7.25, 1.8, 1.04],
    [-0.3, -7.8, 0.94],
    [-12, -9, 1.3],
    [9.3, 7.8, 1.2],
    [-15, 1, 1.4],
    [12, -7, 1.3],
    [16, 3, 1.3],
    [-9.4, -11, 1.15],
  ])
    prop("tree", x, z, Math.floor(random() * 360), s, Math.floor(random() * 4))
  for (let i = 0; i < 48; i++) {
    const t = (i / 48) * Math.PI * 2
    const r = 16 + random() * 4.8
    const x = Math.cos(t) * r,
      z = Math.sin(t) * r
    if ((z > 9 && z < 16) || (z > 7 && Math.abs(x) < 5)) continue
    prop("pine", x, z, Math.floor(random() * 360), 0.75 + random() * 1.08, i % 4)
  }
  for (const [x, z] of [
    [-10, 9.4],
    [9.2, 10.2],
    [-14, 9],
    [-13, -3],
    [15, -7],
    [7, -13],
    [-8, -10],
    [11, -11],
    [-8.5, 9.75],
    [13, 9.7],
  ])
    prop("pine", x, z, (random() * 180) | 0, 0.83 + random() * 0.51, (random() * 4) | 0)
  for (const [x, z] of [
    [-6, 5],
    [5.5, 6.8],
    [-7.8, 7.3],
    [-3.6, 6.9],
    [8.6, 2.3],
    [-4.6, -5.7],
    [1, -7.3],
    [4.9, -4],
    [8, 9.4],
    [-10, 1],
    [12, -5],
    [7, -5.6],
    [-10, 9.8],
    [-2.9, 9.8],
    [3.6, 10.5],
    [-7.8, 9.2],
    [10, 10.4],
    [-11, -6],
  ]) {
    prop("bush", x, z, (random() * 360) | 0, 0.65 + random() * 0.53, (random() * 3) | 0)
    prop("flowers", x - 0.57, z + 0.47, (random() * 360) | 0, 0.87 + random() * 0.48, (random() * 4) | 0)
  }
  for (let i = 0; i < 16; i++) {
    prop(
      "rock",
      (i % 2 ? -1 : 1) * (2.5 + random() * 15),
      (i % 4 < 2 ? 10.98 : 14.3) + random() * 0.24,
      (random() * 360) | 0,
      0.36 + random() * 0.74,
      i % 3,
    )
  }
  prop("player", 0, 8.9, 180)
  for (const [x, z] of [
    [0, 4.3],
    [-3.1, 0.2],
    [3, -4.4],
    [8, 5.5],
    [-8, -3.4],
  ])
    prop("crystal", x, z)
  return level
}

/** A second playable level for checking collisions, stacks and bounces. */
export function playground(): Level {
  const l = createLevel("Physics Yard")
  place(l, "player", { location: [-640, 0, 0] })
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 5 - row; col++)
      place(l, "cube", {
        name: "Block " + (row + 1) + "." + (col + 1),
        location: [145, (col - 2 + row / 2) * 99, row * 98 + 1],
        scale: 0.97,
        dynamic: true,
        variant: (col + row) % 4,
      })
  }
  for (let i = -1; i <= 1; i++) {
    place(l, "sphere", {
      name: ["Amber", "Snow", "Azure"][i + 1],
      location: [-280, i * 184, 190 + 115 * Math.abs(i)],
      dynamic: true,
      scale: 0.88,
      variant: [2, 0, 3][i + 1],
    })
  }
  for (let i = -3; i <= 3; i++) {
    place(l, "fence", { location: [920, i * 300, 0] })
    for (const s of [-1, 1]) place(l, "fence", { location: [i * 300, s * 900, 0], yaw: 90 })
    for (const s of [-1, 1])
      place(l, "pine", {
        location: [1120 + 40 * (i % 2), i * 350 + s * 90, 0],
        scale: s > 0 ? 1.4 : 0.82,
        variant: i + 3,
      })
  }
  for (const y of [-675, 675]) {
    place(l, "cottage", { location: [590, y, 0], yaw: 180, variant: y > 0 ? 2 : 0 })
    place(l, "tree", { location: [-50, y, 0] })
    place(l, "pine", { location: [-530, y * 1.11, 0], scale: 1.45 })
  }
  return l
}
