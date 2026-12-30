import { localOf, placeIn, type Frame, type Spot } from '../site'

/**
 * Where a feeder for deer stands on the land above the left bank, between the dry gully and the hollow way, and the hide from which people watch
 * it: plain x and z, metres. Both were looked for in the finished forest: level ground on which nothing stands or lies, a free view from one
 * to the other between the bushes, and room for deer all around the tray. Trees and stones do not make room for them, or every saved walk would end.
 */
const [FEEDER_AT, HIDE_AT]: readonly [Spot, Spot] = [[-14, -36], [1.1, -28.9]]

/** The frame of something at `here` whose b axis points `there`. */
const lookingAt = ([x, z]: Spot, [tx, tz]: Spot): Frame => ({ x, z, yaw: Math.atan2(x - tx, tz - z) })

/** Whoever sits in it looks along b. Seen that way a runs to the left. */
export const HIDE: Frame = lookingAt(HIDE_AT, FEEDER_AT)
/** The feeder does not turn its long side straight to the hide: one also sees the gable, and animals at the tray more from the side. Radians. */
const TURNED = 0.75
/** a runs along the ridge of the roof, b across. */
export const FEEDER: Frame = { x: FEEDER_AT[0], z: FEEDER_AT[1], yaw: HIDE.yaw + TURNED }

/**
 * The tray: half of its length and width, how high its floor lies, and the upper edge of its rim, metres above the ground in the middle. Low enough
 * for fawns, and the rim is higher than a step, or people would walk onto the hay.
 */
export const TRAY = { halfA: 0.8, halfB: 0.37, floor: 0.36, rim: 0.5 } as const

/** Metres from a rectangle in the axes of a frame, 0 inside. */
export const outside = (frame: Frame, x: number, z: number, halfA: number, from: number, to: number): number => {
  const [a, b] = localOf(frame, x, z)
  return Math.hypot(Math.max(0, Math.abs(a) - halfA), Math.max(0, from - b, b - to))
}

/** No animal goes in here, however small: below the tray, and into the hide between its wall and its screen. Metres, `half` along a and `across` along b. */
const CLOSED = [{ frame: FEEDER, half: TRAY.halfA, across: [-TRAY.halfB, TRAY.halfB] }, { frame: HIDE, half: 1.15, across: [-0.45, 1.1] }] as const
/** Whoever is further away from the middle of one of them does not touch it, metres. */
const NEAR = 3
/** How far an animal is from the closest of them, metres. Infinity everywhere else. */
export const distanceToFeeder = (x: number, z: number): number => {
  let nearest = Infinity
  for (const { frame, half, across: [from, to] } of CLOSED) {
    if (Math.abs(x - frame.x) < NEAR && Math.abs(z - frame.z) < NEAR) nearest = Math.min(nearest, outside(frame, x, z, half, from, to))
  }
  return nearest
}

/**
 * Where nobody can stand since these were built, in the axes of each, metres: half of the length along a, and from where to where across it. `to`:
 * the nearest places across it that are free, also for elbows. In the hide that is all from behind the wall to the front of the bench.
 */
const BUILT_OVER = [
  { frame: FEEDER, half: 1.2, across: [-0.7, 0.7], to: [-0.8, 0.8] },
  { frame: HIDE, half: 1.4, across: [-0.65, 0.2], to: [-0.75, 0.5] },
] as const

/** Whoever is higher above the ground than this has climbed onto the roof of the hide, and is not in the way of anything: metres. */
const ON_TOP = 1.35

/**
 * Saved walks did not end when the feeder was built, because the forest stayed the same. Some may have stopped right where it stands now, and
 * nobody gets out of solid wood by walking: they go on beside it. Everywhere else this is the same place. `up`: metres above the ground.
 */
export const besideFeeder = (x: number, z: number, up = 0): Spot => {
  if (up > ON_TOP) return [x, z]
  for (const { frame, half, across: [from, until], to: [before, behind] } of BUILT_OVER) {
    const [a, b] = localOf(frame, x, z)
    if (Math.abs(a) < half && b > from && b < until) return placeIn(frame, a, b - before < behind - b ? before : behind)
  }
  return [x, z]
}
