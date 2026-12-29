export type Vec3 = [number, number, number]

export interface Bounds {
  x: number
  y: number
  z: number
  hx: number
  hy: number
  hz: number
  cos: number
  sin: number
}

export const EPS = 1e-8

/** Coordinates and distances in a box's rotated frame, in world centimeters. */
export function diskOverlaps(b: Bounds, [x, y]: Vec3, radius: number): boolean {
  const dx = x - b.x,
    dy = y - b.y
  const u = Math.max(0, Math.abs(dx * b.cos + dy * b.sin) - b.hx)
  const v = Math.max(0, Math.abs(dy * b.cos - dx * b.sin) - b.hy)
  return u * u + v * v < radius * radius - EPS
}

export interface Contact {
  t: number
  nx: number
  ny: number
}

/**
 * Sweep the center along a box expanded by a disk. The boundary consists
 * of four straight spans and four quarter circles. Keeping the arcs lets
 * the character slide around a corner with its actual circular footprint.
 */
export function sweepDisk(b: Bounds, [x, y]: Vec3, radius: number, dx: number, dy: number): Contact | null {
  const { cos, sin, hx, hy } = b
  const px = (x - b.x) * cos + (y - b.y) * sin
  const py = (y - b.y) * cos - (x - b.x) * sin
  const vx = dx * cos + dy * sin
  const vy = dy * cos - dx * sin
  const endX = px + vx,
    endY = py + vy
  if (
    Math.min(px, endX) > hx + radius ||
    Math.max(px, endX) < -hx - radius ||
    Math.min(py, endY) > hy + radius ||
    Math.max(py, endY) < -hy - radius
  )
    return null
  const hit = (t: number, nx: number, ny: number): Contact => ({
    t: Math.max(0, t),
    nx: nx * cos - ny * sin,
    ny: ny * cos + nx * sin,
  })
  const sx = vx > 0 ? -1 : 1
  const sy = vy > 0 ? -1 : 1
  if (Math.abs(vx) > EPS) {
    const t = (sx * (hx + radius) - px) / vx
    if (t >= -EPS && t <= 1 && Math.abs(py + vy * t) <= hy) return hit(t, sx, 0)
  }
  if (Math.abs(vy) > EPS) {
    const t = (sy * (hy + radius) - py) / vy
    if (t >= -EPS && t <= 1 && Math.abs(px + vx * t) <= hx) return hit(t, 0, sy)
  }
  const a = vx * vx + vy * vy
  if (a < EPS * EPS) return null
  for (const ax of [-hx, hx]) {
    for (const ay of [-hy, hy]) {
      const u = px - ax,
        v = py - ay
      const dot = vx * u + vy * v
      const cross = vx * v - vy * u
      const disc = a * radius * radius - cross * cross
      if (disc <= 0 || dot >= 0) continue
      const t = (-dot - Math.sqrt(disc)) / a
      if (t < -EPS || t > 1) continue
      const nx = u + vx * t,
        ny = v + vy * t
      if (nx * ax >= 0 && ny * ay >= 0) return hit(t, nx / radius, ny / radius)
    }
  }
  // An edited or moving collider may already overlap the character.
  // Allow movement away from it while blocking further penetration.
  const closestX = Math.max(-hx, Math.min(hx, px))
  const closestY = Math.max(-hy, Math.min(hy, py))
  let nx = px - closestX,
    ny = py - closestY
  const distance = Math.hypot(nx, ny)
  if (distance >= radius) return null
  if (distance > EPS) {
    nx /= distance
    ny /= distance
  } else if (hx - Math.abs(px) < hy - Math.abs(py)) {
    nx = px < 0 ? -1 : 1
  } else {
    ny = py < 0 ? -1 : 1
  }
  return nx * vx + ny * vy < -EPS ? hit(0, nx, ny) : null
}

/** Intersect a finite segment with the three slabs in box space. */
export function traceBox(b: Bounds, [x, y, z]: Vec3, [dx, dy, dz]: Vec3): { t: number; normal: Vec3 } | null {
  const { cos, sin } = b
  const origin = [(x - b.x) * cos + (y - b.y) * sin, (y - b.y) * cos - (x - b.x) * sin, z - b.z]
  const delta = [dx * cos + dy * sin, dy * cos - dx * sin, dz]
  const half = [b.hx, b.hy, b.hz]
  const n: Vec3 = [0, 0, 0]
  let near = 0,
    far = 1
  for (let i = 0; i < 3; i++) {
    if (Math.abs(delta[i]) <= EPS) {
      if (Math.abs(origin[i]) > half[i] + EPS) return null
      continue
    }
    const a = (-half[i] - origin[i]) / delta[i]
    const c = (half[i] - origin[i]) / delta[i]
    if (Math.min(a, c) > near) {
      near = Math.min(a, c)
      n.fill(0)
      n[i] = -Math.sign(delta[i])
    }
    far = Math.min(far, Math.max(a, c))
    if (far < near) return null
  }
  return { t: near, normal: [n[0] * cos - n[1] * sin, n[0] * sin + n[1] * cos, n[2]] }
}
