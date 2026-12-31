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
/** The way of a hand from rest to rest, 0..1: people move with the least jerk, slow at both ends and fastest in the middle. */
export const minimumJerk = (t: number): number => {
  const x = clamp01(t)
  return x * x * x * (10 + x * (6 * x - 15))
}
/** The smaller one of two numbers, without an edge where they are closer to each other than `soft`. */
export const softMin = (a: number, b: number, soft: number): number => {
  const h = Math.max(soft - Math.abs(a - b), 0) / soft
  return Math.min(a, b) - h * h * soft * 0.25
}
/** The larger one, in the same way. */
export const softMax = (a: number, b: number, soft: number): number => -softMin(-a, -b, soft)
/** What stands behind the point: 0.25 of 2.25, and 0.75 of -0.25. */
export const fraction = (v: number): number => v - Math.floor(v)
/** A list of numbers, typed or not. */
interface Numbers { readonly length: number; reduce(join: (sum: number, v: number) => number, from: number): number }
export const total = (values: Numbers): number => values.reduce((sum, v) => sum + v, 0)
export const mean = (values: Numbers): number => total(values) / values.length
const TURN = 2 * Math.PI
/** The short way round from one direction to another, radians. */
export const turnBetween = (from: number, to: number): number => ((((to - from + Math.PI) % TURN) + TURN) % TURN) - Math.PI
/** Frame-rate independent easing factor. */
export const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt)
/** Something that moves with a weight of its own: where it is, and its speed. */
export interface Moving { readonly at: number; readonly speed: number }
/** The same a moment later, pulled to `goal` by a spring that never swings beyond it: it begins and ends softly. `rate`: per second. */
export const pulled = ({ at, speed }: Moving, goal: number, rate: number, dt: number): Moving => {
  const [off, kept] = [at - goal, Math.exp(-rate * dt)]
  const drift = speed + rate * off
  const left = (off + drift * dt) * kept
  return { at: goal + left, speed: drift * kept - rate * left }
}

/** What muscles can do: the highest speed, and how fast they get there, per second and per second squared. */
export interface Muscles { readonly most: number; readonly push: number }
/** The same, driven to `goal` by muscles. It stays with a goal that moves slowly, and hurries to one that is suddenly somewhere else. */
export const driven = (now: Moving, goal: number, { most, push }: Muscles, dt: number): Moving => {
  if (dt <= 0) return now
  const [off, each] = [goal - now.at, push * dt]
  // No faster than it can still stop in time, which it does in steps.
  const fastest = Math.min(most, Math.sqrt((each * each) / 4 + 2 * push * Math.abs(off)) - each / 2)
  const speed = now.speed + clamp(clamp(off / dt, -fastest, fastest) - now.speed, -each, each)
  return { at: now.at + speed * dt, speed }
}

export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
export const add = (a: Vec3, b: Vec3): Vec3 => vec3(a.x + b.x, a.y + b.y, a.z + b.z)
export const sub = (a: Vec3, b: Vec3): Vec3 => vec3(a.x - b.x, a.y - b.y, a.z - b.z)
export const scale = (a: Vec3, s: number): Vec3 => vec3(a.x * s, a.y * s, a.z * s)
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z)
export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a)
  return l > 1e-9 ? scale(a, 1 / l) : vec3(0, 1, 0)
}
/** Seen from above: without the height, how long that is, and how far two places are from each other. */
export const level = ({ x, z }: Vec3): Vec3 => vec3(x, 0, z)
export const levelLength = ({ x, z }: Pick<Vec3, 'x' | 'z'>): number => Math.hypot(x, z)
export const levelDistance = (a: Pick<Vec3, 'x' | 'z'>, b: Pick<Vec3, 'x' | 'z'>): number => Math.hypot(a.x - b.x, a.z - b.z)
/** How steep a ground is, metres up for every metre: from what lies `reach` metres away on all four sides. */
export const steepness = (heightAt: (x: number, z: number) => number, x: number, z: number, reach: number): number =>
  Math.hypot(heightAt(x + reach, z) - heightAt(x - reach, z), heightAt(x, z + reach) - heightAt(x, z - reach)) / (reach * 2)
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => vec3(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t))
/** From one place to another, but not further than `most`. */
export const moveToward = (from: Vec3, to: Vec3, most: number): Vec3 => {
  const way = sub(to, from)
  return add(from, scale(way, Math.min(1, most / Math.max(1e-9, length(way)))))
}

export interface Quat { readonly x: number; readonly y: number; readonly z: number; readonly w: number }

export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const u = vec3(q.x, q.y, q.z)
  const t = scale(cross(u, v), 2)
  return add(add(v, scale(t, q.w)), cross(u, t))
}
/** Where the points of something lie in the world that is `size` times as large as its shape, has turned, and is at this place. */
export const placedBy = (at: Vec3, turn: Quat, size: number) => (point: Vec3): Vec3 => add(at, rotate(turn, scale(point, size)))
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
/** From one unit direction to another, but no further than `most` radians. */
export const turnedToward = (from: Vec3, to: Vec3, most: number): Vec3 => {
  const { x, y, z, w } = quatBetween(from, to)
  const half = Math.atan2(Math.hypot(x, y, z), w)
  return 2 * half <= most ? to : rotate(quatFromAxis(normalize(vec3(x, y, z)), most), from)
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
export const quatMix = (a: Quat, b: Quat, t: number): Quat => quatLerp(a, quatNear(b, a), t)
/** The same turn, written as the one of its two quaternions that is closer to another one: between them lies the shorter way. */
export const quatNear = (q: Quat, other: Quat): Quat =>
  (q.x * other.x + q.y * other.y + q.z * other.z + q.w * other.w < 0 ? { x: -q.x, y: -q.y, z: -q.z, w: -q.w } : q)
/** From one turn to another, on the way that these two quaternions stand for, even if it is the longer one. */
export const quatLerp = (a: Quat, b: Quat, t: number): Quat => {
  const [x, y, z, w] = [lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t), lerp(a.w, b.w, t)]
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
