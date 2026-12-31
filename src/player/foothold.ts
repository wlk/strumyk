import { clamp, lerp3, levelDistance, smoothstep, vec3, type Vec3 } from '../core/math'
import { aheadOf } from './head'

/** Height of what a foot can stand on, or null: there is a tree, or it is too high for a step. */
export type Footing = (x: number, z: number) => number | null

/** The same without what is higher than this, metres in the world: there is no room for the leg up there. */
export const upTo = (footing: Footing, highest: number): Footing => (x, z) => {
  const height = footing(x, z)
  return height !== null && height > highest ? null : height
}

/** What a whole boot stands on. */
export interface Foothold {
  /** On the sole, below the ankle. */
  readonly at: Vec3
  /** Pitch of the sole, radians: uphill (+) or downhill (-). */
  readonly slope: number
}

/** Both ends of a boot, seen from the ankle, metres, and the places in between at which the ground is looked at. */
export const HEEL = -0.06
export const TIP = 0.18
const SOLE = [HEEL, 0, 0.06, 0.12, TIP] as const
const BALL = { place: 2, along: SOLE[2] } as const
/** Ankles follow slopes up to here, radians. Further up only the toes touch the ground, further down only the heel. */
const ANKLE = { uphill: 0.45, downhill: 0.6 } as const
/** Ground that rises in the middle of the boot by this much is no slope but an edge, and the foot lies level on it, metres. */
const EDGE = { from: 0.02, to: 0.06 } as const
/** With more room than this below the ball of the foot it carries nothing, metres. */
const HOLLOW = 0.04
/** Where else a boot finds a better place, metres ahead or behind, the nearest first. */
const AROUND = [0.06, -0.06, 0.12, -0.12] as const
/** Halvings that find out how far a boot gets. */
const ROUNDS = 5
/** Distance between two places on the way of a foot at which something can be in the way, and how far that is looked for, metres. */
const PROBED = { every: 0.1, most: 1 } as const

/** The ground below every place of `SOLE`, or null if there is no room for the whole boot. */
const groundBelow = (footing: Footing, { x, z }: Vec3, yaw: number): readonly number[] | null => {
  const ahead = aheadOf(yaw)
  const heights: number[] = []
  for (const along of SOLE) {
    const height = footing(x + ahead.x * along, z + ahead.z * along)
    if (height === null) return null
    heights.push(height)
  }
  return heights
}
/** `isFirm`: the ball of the foot carries weight. */
interface Resting extends Foothold { readonly isFirm: boolean }
/** The sole is stiff: it lies on whatever is highest below it. */
const restingOn = ({ x, z }: Vec3, ground: readonly number[]): Resting => {
  const [heel, ball, tip] = [ground[0]!, ground[BALL.place]!, ground.at(-1)!]
  const level = smoothstep(EDGE.from, EDGE.to, ball - (heel + tip) / 2)
  const slope = clamp(Math.atan((tip - heel) / (TIP - HEEL)), -ANKLE.downhill, ANKLE.uphill) * (1 - level)
  const rise = Math.tan(slope)
  const y = ground.reduce((highest, height, i) => Math.max(highest, height - rise * SOLE[i]!), -Infinity)
  return { at: vec3(x, y, z), slope, isFirm: y + rise * BALL.along - ball < HOLLOW }
}

const restingAt = (footing: Footing, at: Vec3, yaw: number): Resting | null => {
  const ground = groundBelow(footing, at, yaw)
  return ground && restingOn(at, ground)
}

/** How a boot stands right here. Null if there is no room for all of it. */
export const footholdAt = (footing: Footing, at: Vec3, yaw: number): Foothold | null => restingAt(footing, at, yaw)
/** The same around here: nobody treads on the edge of a step with nothing but the heel or the tip of the toes. */
const firmFootholdAt = (footing: Footing, at: Vec3, yaw: number): Foothold | null => {
  const here = restingAt(footing, at, yaw)
  if (!here || here.isFirm) return here
  const ahead = aheadOf(yaw)
  for (const by of AROUND) {
    const there = restingAt(footing, vec3(at.x + ahead.x * by, at.y, at.z + ahead.z * by), yaw)
    if (there?.isFirm) return there
  }
  return here
}

/**
 * As far toward `goal` as a boot gets from below the body: not into a tree, a trunk or a steep bank, and not to the other side
 * of it. `level` is where it stands if there is no room at all.
 */
export const footholdToward = (footing: Footing, goal: Vec3, below: Vec3, yaw: number, level: number): Foothold => {
  const taken = firstTaken(footing, below, goal)
  const there = taken === 1 ? firmFootholdAt(footing, goal, yaw) : null
  if (there) return there
  const [firm, any] = furthest(footing, below, lerp3(below, goal, taken), yaw)
  return firm ?? any ?? { at: { ...below, y: footing(below.x, below.z) ?? level }, slope: 0 }
}
/** The last places on the way where a boot has room: one where it stands firmly, and any. */
const furthest = (footing: Footing, from: Vec3, to: Vec3, yaw: number): readonly [Foothold | null, Foothold | null] => {
  let [free, most] = [0, 1]
  let [firm, any]: [Foothold | null, Foothold | null] = [null, null]
  for (let i = 0; i < ROUNDS; i++) {
    const middle = (free + most) / 2
    const found = restingAt(footing, lerp3(from, to, middle), yaw)
    any = found ?? any
    if (found?.isFirm) { firm = found; free = middle } else most = middle
  }
  return [firm, any]
}
/** Share of the way at which something is in it, or 1. */
const firstTaken = (footing: Footing, from: Vec3, to: Vec3): number => {
  const long = levelDistance(to, from)
  for (let way = PROBED.every; way < Math.min(long, PROBED.most); way += PROBED.every) {
    const { x, z } = lerp3(from, to, way / long)
    if (footing(x, z) === null) return way / long
  }
  return 1
}
