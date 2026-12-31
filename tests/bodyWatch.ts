import { add, distance, dot, levelDistance, quatFromYaw, quatInverse, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import type { Posture } from '../src/player/figure'
import type { Touched } from '../src/player/footing'
import { fingerBone, SIDES, type Bone, type FigurePose, type Side } from '../src/player/skeleton'
import { beyondLimits, insideEachOther, jointsOf, weightOf } from './anatomy'
import { solePoints } from './walkScene'

/**
 * The bone that each one hangs on, and how fast it turns against that, a kick and a throw included: radians per second. The shin of a football
 * player who kicks turns by 33 when it meets the ball, and a straight leg that is pulled up needs a little more for a moment.
 */
const HANGS_ON = { chest: 'pelvis', head: 'chest', thigh: 'pelvis', shin: 'thigh', foot: 'shin', upperArm: 'chest', foreArm: 'upperArm', hand: 'foreArm' } as const
type Turning = keyof typeof HANGS_ON
const FASTEST: Readonly<Record<Turning, number>> = { chest: 9, head: 12, thigh: 27, shin: 35, foot: 27, upperArm: 16, foreArm: 20, hand: 31 }
/** By how much something changes its speed from one step to the next: m/s. A foot that lands stops within a few of them. */
const JOLTS = { eyes: 1.5, pelvis: 2, chest: 1.6, hand: 4, foreArm: 4, shin: 5, foot: 4 } as const
/** Parts of a body are soft, and so are clothes: they give way by this much, metres. Two hands hardly do. */
const SOFT = { limbs: 0.045, hands: 0.015 } as const
const softOf = (pair: string): number => (/(hand|fingers), \w+ (hand|fingers)$/.test(pair) ? SOFT.hands : SOFT.limbs)
/**
 * Feet on the ground stay where they are: metres in one step, and altogether. They do not sink into it, nor does a knee, metres. How long a walker
 * and a runner may have both feet in the air, and how long one foot may hang there while its owner stands or walks: seconds.
 */
const FEET = { touches: 0.006, slides: 0.004, slid: 0.03, sinks: 0.03, near: 0.02, walking: 0.12, running: 0.25, hangsStanding: 0.6, hangsWalking: 0.75 } as const
/** The tip of a finger may get as far into leaves and moss, metres. */
const HAND_SINKS = 0.02
/** m/s */
const PACE = { stands: 0.2, runs: 2.6, still: 0.05 } as const
/** Whoever has stood still for so long, seconds, has the middle of their weight above their feet, or this close to them, metres. Boots are so wide to both sides. */
const BALANCE = { after: 0.5, off: 0.03, boot: 0.045 } as const

/** What is to be seen of a body in one step. */
export interface Sight { readonly pose: FigurePose; readonly posture: Posture }
/** What no healthy adult can do or would do, and by how much more than they can: of each kind the worst. */
export type Faults = ReadonlyMap<string, number>

const boneOf = (name: Turning, side: Side): Bone => (name === 'chest' || name === 'head' ? name : `${side}:${name}`)
const angleOf = ({ x, y, z, w }: Quat): number => 2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w))
/** How fast each bone turns against the one that it hangs on, radians per second. */
export const spinsOf = (before: FigurePose, now: FigurePose, side: Side, dt = STEP): readonly (readonly [Turning, number])[] =>
  (Object.entries(HANGS_ON) as readonly [Turning, string][]).map(([bone, other]) => {
    const parent = other === 'pelvis' ? other : boneOf(other as Turning, side)
    const against = (pose: FigurePose): Quat => quatMultiply(quatInverse(pose.get(parent)!.rotation), pose.get(boneOf(bone, side))!.rotation)
    return [bone, angleOf(quatMultiply(quatInverse(against(before)), against(now))) / dt] as const
  })
export const fasterThanPeople = (before: FigurePose, now: FigurePose, side: Side, dt = STEP): readonly (readonly [Turning, number])[] =>
  spinsOf(before, now, side, dt).map(([bone, speed]) => [bone, Math.max(0, speed - FASTEST[bone])] as const)

/** Around these points, seen from above. */
const hullOf = (points: readonly Vec3[]): readonly Vec3[] => {
  const sorted = points.toSorted((a, b) => a.x - b.x || a.z - b.z)
  const half = (list: readonly Vec3[]): readonly Vec3[] => list.reduce<readonly Vec3[]>((hull, p) => {
    let kept = hull
    while (kept.length > 1) {
      const [a, b] = [kept.at(-2)!, kept.at(-1)!]
      if ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) > 0) break
      kept = kept.slice(0, -1)
    }
    return [...kept, p]
  }, []).slice(0, -1)
  return [...half(sorted), ...half(sorted.toReversed())]
}
/** How far a place is outside of all these points, seen from above: metres, 0 between them. */
const outside = (points: readonly Vec3[], at: Vec3): number => {
  const hull = hullOf(points)
  const edges = hull.map((from, i) => {
    const [way, off] = [sub(hull[(i + 1) % hull.length]!, from), sub(at, from)]
    const share = Math.min(1, Math.max(0, (off.x * way.x + off.z * way.z) / Math.max(1e-9, way.x * way.x + way.z * way.z)))
    return { isInside: way.x * off.z - way.z * off.x >= 0, far: Math.hypot(off.x - way.x * share, off.z - way.z * share) }
  })
  return edges.every(({ isInside }) => isInside) ? 0 : Math.min(...edges.map(({ far }) => far))
}

/** How deep a place is inside of something solid, seen from another one that is outside: metres. */
const depthOf = (touched: Touched, from: Vec3, at: Vec3): number => {
  const surface = touched(from, at)
  return surface ? dot(sub(surface.point, at), surface.normal) : 0
}

interface FootBefore { readonly points: readonly Vec3[]; readonly touched: number; readonly slid: number; readonly hangs: number }
const NEVER: FootBefore = { points: [], touched: 0, slid: 0, hangs: 0 }

/** Follows one body step by step, and tells whatever is wrong with it. */
export class BodyWatch {
  private before: Sight | null = null
  private places: ReadonlyMap<string, { readonly at: Vec3; readonly speed: Vec3 | null }> = new Map()
  private feet: Readonly<Record<Side, FootBefore>> = { left: NEVER, right: NEVER }
  /** For so long both feet have been in the air, and the player has not moved: seconds. */
  private aloft = 0
  private stood = 0
  private faults = new Map<string, number>()

  see(now: Sight): Faults {
    this.faults = new Map()
    for (const side of SIDES) {
      for (const [joint, by] of beyondLimits(jointsOf(now.pose, side))) this.note(joint, by)
      if (this.before) for (const [bone, by] of fasterThanPeople(this.before.pose, now.pose, side)) this.note(`${bone} turns`, by)
    }
    for (const { pair, depth } of insideEachOther(now.pose)) this.note(pair.replace(/left |right /g, '').replace(', ', ' in '), depth - softOf(pair))
    this.jolts(now)
    this.steps(now)
    this.before = now
    return this.faults
  }

  private note(what: string, by: number): void {
    if (by > 1e-6) this.faults.set(what, Math.max(by, this.faults.get(what) ?? 0))
  }

  /** Hands are seen from the chest, which goes along with a view that is turned at once. */
  private jolts({ pose, posture }: Sight): void {
    const [chest, pelvis, back] = [pose.get('chest')!.position, pose.get('pelvis')!.position, quatFromYaw(-posture.yaw)]
    const placeOf = (what: keyof typeof JOLTS, side: Side): Vec3 => {
      if (what === 'eyes') return posture.level
      if (what === 'pelvis' || what === 'chest') return pose.get(what)!.position
      const at = pose.get(`${side}:${what}`)!.position
      return what === 'foot' ? at : what === 'shin' ? sub(at, pelvis) : rotate(back, sub(at, chest))
    }
    const places = new Map<string, { readonly at: Vec3; readonly speed: Vec3 | null }>()
    for (const side of SIDES) for (const [what, most] of Object.entries(JOLTS) as [keyof typeof JOLTS, number][]) {
      const [at, before] = [placeOf(what, side), this.places.get(side + what)]
      const speed = before ? scale(sub(at, before.at), 1 / STEP) : null
      if (speed && before?.speed) this.note(`${what} jolts`, distance(speed, before.speed) - most)
      places.set(side + what, { at, speed })
    }
    this.places = places
  }

  private steps({ pose, posture }: Sight): void {
    const { grounded, climb, seat, kick, lunge, motion, footing, touched } = posture
    const speed = Math.hypot(motion.x, motion.z)
    const isFree = grounded && !climb && !seat
    const above = (at: Vec3): number => at.y - (footing(at.x, at.z) ?? -Infinity)
    const gaps = SIDES.map((side) => Math.min(...solePoints({ pose }, side).map(above)))
    this.feet = isFree ? { left: this.step('left', pose, gaps[0]!, kick?.side === 'left', speed), right: this.step('right', pose, gaps[1]!, kick?.side === 'right', speed) } : { left: NEVER, right: NEVER }
    if (isFree) for (const side of SIDES) {
      this.note('knee in the ground', -above(pose.get(`${side}:shin`)!.position))
      // Hands that are busy dig, or take something out of the leaves.
      if (!posture.things[side] && !posture.reaching[side]) this.note('hand in something solid', depthOf(touched, pose.get(`${side}:upperArm`)!.position, pose.get(fingerBone(side, 2, 2))!.position) - HAND_SINKS)
    }
    this.aloft = isFree && !kick && gaps.every((gap) => gap >= FEET.near) ? this.aloft + STEP : 0
    this.note('both feet in the air', this.aloft - (speed > PACE.runs ? FEET.running : FEET.walking))
    this.stood = isFree && !kick && !lunge && speed < PACE.still && gaps.every((gap) => gap < FEET.near) ? this.stood + STEP : 0
    if (this.stood > BALANCE.after) this.note('out of balance', outside(SIDES.flatMap((side) => bootOf(pose, side)), weightOf(pose)) - BALANCE.off)
  }

  private step(side: Side, pose: FigurePose, gap: number, isKicking: boolean, speed: number): FootBefore {
    const [points, before] = [solePoints({ pose }, side), this.feet[side]]
    const touched = !isKicking && gap < FEET.touches ? before.touched + 1 : 0
    // A foot that rolls from the heel to the toes always has a point that stays where it is.
    const slides = touched > 2 ? Math.min(...points.map((point, i) => levelDistance(point, before.points[i]!))) : 0
    const slid = touched > 2 ? before.slid + slides : 0
    const hangs = !isKicking && gap > FEET.near ? before.hangs + STEP : 0
    this.note('foot slides', slides - FEET.slides)
    this.note('foot has slid', slid - FEET.slid)
    this.note('foot in the ground', -gap - FEET.sinks)
    this.note('foot hangs', hangs - (speed < PACE.stands ? FEET.hangsStanding : FEET.hangsWalking))
    return { points, touched, slid, hangs }
  }
}
/** Both edges of a sole. */
const bootOf = (pose: FigurePose, side: Side): readonly Vec3[] => {
  const { rotation } = pose.get(`${side}:foot`)!
  return solePoints({ pose }, side).flatMap((point) => [-1, 1].map((aside) => add(point, rotate(rotation, vec3(aside * BALANCE.boot, 0, 0)))))
}
