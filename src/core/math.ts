export interface Vec3 { readonly x: number; readonly y: number; readonly z: number }

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
export const clamp01 = (v: number): number => clamp(v, 0, 1)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const smoothstep = (lo: number, hi: number, v: number): number => {
  const t = clamp01((v - lo) / (hi - lo))
  return t * t * (3 - 2 * t)
}
/** The place on the line from a to b that is closest to x, z: 0 at a, 1 at b. */
export const shareAlong = (ax: number, az: number, bx: number, bz: number, x: number, z: number): number => {
  const [dx, dz] = [bx - ax, bz - az]
  return clamp01(((x - ax) * dx + (z - az) * dz) / Math.max(1e-9, dx * dx + dz * dz))
}
/** Frame-rate independent easing factor. */
export const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt)

export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
export const add = (a: Vec3, b: Vec3): Vec3 => vec3(a.x + b.x, a.y + b.y, a.z + b.z)
export const sub = (a: Vec3, b: Vec3): Vec3 => vec3(a.x - b.x, a.y - b.y, a.z - b.z)
export const scale = (a: Vec3, s: number): Vec3 => vec3(a.x * s, a.y * s, a.z * s)
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z)
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a)
  return l > 1e-9 ? scale(a, 1 / l) : vec3(0, 1, 0)
}
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => vec3(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t))

export interface Quat { readonly x: number; readonly y: number; readonly z: number; readonly w: number }

export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const u = vec3(q.x, q.y, q.z)
  const t = scale(cross(u, v), 2)
  return add(add(v, scale(t, q.w)), cross(u, t))
}
export const quatFromYaw = (yaw: number): Quat => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
export const quatInverse = ({ x, y, z, w }: Quat): Quat => ({ x: -x, y: -y, z: -z, w })
/** Turn around a unit axis. */
export const quatFromAxis = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2)
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) }
}
/** Shortest rotation that turns one unit direction into another. */
export const quatBetween = (from: Vec3, to: Vec3): Quat => {
  const w = 1 + dot(from, to)
  if (w < 1e-6) return quatFromAxis(normalize(cross(from, Math.abs(from.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0))), Math.PI)
  const { x, y, z } = cross(from, to)
  const l = Math.hypot(x, y, z, w)
  return { x: x / l, y: y / l, z: z / l, w: w / l }
}
/** The rotation that turns the world axes into three directions at right angles, right-handed. */
export const quatFromAxes = (x: Vec3, y: Vec3, z: Vec3): Quat => {
  const trace = x.x + y.y + z.z
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1)
    return { x: (y.z - z.y) / s, y: (z.x - x.z) / s, z: (x.y - y.x) / s, w: s / 4 }
  }
  if (x.x > y.y && x.x > z.z) {
    const s = 2 * Math.sqrt(1 + x.x - y.y - z.z)
    return { x: s / 4, y: (y.x + x.y) / s, z: (z.x + x.z) / s, w: (y.z - z.y) / s }
  }
  if (y.y > z.z) {
    const s = 2 * Math.sqrt(1 + y.y - x.x - z.z)
    return { x: (y.x + x.y) / s, y: s / 4, z: (z.y + y.z) / s, w: (z.x - x.z) / s }
  }
  const s = 2 * Math.sqrt(1 + z.z - x.x - y.y)
  return { x: (z.x + x.z) / s, y: (z.y + y.z) / s, z: s / 4, w: (x.y - y.x) / s }
}
/** Part of the way from one rotation to another, the short way round. */
export const quatMix = (a: Quat, b: Quat, t: number): Quat => {
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1
  const [x, y, z, w] = [lerp(a.x, b.x * sign, t), lerp(a.y, b.y * sign, t), lerp(a.z, b.z * sign, t), lerp(a.w, b.w * sign, t)]
  const l = Math.hypot(x, y, z, w)
  return l > 1e-9 ? { x: x / l, y: y / l, z: z / l, w: w / l } : a
}
/** Shortest rotation that turns +Y into the given unit direction. */
export const quatFromUp = (dir: Vec3): Quat => {
  const w = 1 + dir.y
  if (w < 1e-6) return { x: 1, y: 0, z: 0, w: 0 }
  const l = Math.hypot(dir.z, dir.x, w)
  return { x: dir.z / l, y: 0, z: -dir.x / l, w: w / l }
}
export const quatMultiply = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
})

/** How many values of an ascending list are below the limit. */
export const countBelow = (ascending: ArrayLike<number>, limit: number): number => {
  let [low, high] = [0, ascending.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (ascending[middle]! < limit) low = middle + 1
    else high = middle
  }
  return low
}
