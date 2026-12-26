import { add, clamp01, dot, ease, lerp, lerp3, smoothstep, sub, vec3, type Vec3 } from '../core/math'
import { aheadOf, rightOf } from './head'
import { signOf, SIDES, type Side } from './skeleton'

/** The step that is being made: how many were made before, how much of it is done, and its length in metres. */
export interface Stride { readonly count: number; readonly progress: number; readonly length: number }

export interface Walk {
  /** Point between the feet. */
  readonly feet: Vec3
  readonly yaw: number
  /** Metres per second. */
  readonly motion: Vec3
  readonly grounded: boolean
  readonly stride: Stride
  /** Height of what a foot can stand on near the player, or null. */
  readonly footing: (x: number, z: number) => number | null
}

export interface FootPose {
  /** Middle of the ankle on the ground below. */
  readonly at: Vec3
  readonly yaw: number
  /** Toes down (+) or up (-), radians. */
  readonly tilt: number
}
type Move =
  | { readonly type: 'stand' }
  /** A step of the walk, driven by the way that is covered: `begun` and `landing` count steps. */
  | { readonly type: 'stride'; readonly from: Vec3; readonly yaw: number; readonly begun: number; readonly landing: number }
  /** A small step on the spot, driven by time. */
  | { readonly type: 'settle'; readonly from: Vec3; readonly yaw: number; readonly time: number }
interface Foot extends FootPose { readonly move: Move }

const STAND: Move = { type: 'stand' }
/** Half the distance between the feet, how far they stand ahead of the middle of the body, and how far the toes point outward. */
const STANCE = { apart: 0.1, ahead: 0.05, outward: 0.12 } as const
/** Slower than this the feet stand, m/s. */
const WALKING = 0.25
/** The foot lands this part of a step ahead of the body. */
const AHEAD = 0.45
/** A foot that is left further behind than this follows before it is its turn: at the first step, and in a run. Metres. */
const TRAIL = 0.46
/** How high a foot is lifted: walking, and more for every m/s. */
const LIFT = { least: 0.05, perSpeed: 0.03 } as const
const SETTLE = { seconds: 0.26, distance: 0.09, angle: 0.45, lift: 0.045 } as const
/** The hips follow the view when it turns further than this, radians. */
const TWIST = 0.6
const TURN_RATE = 9
/** In the air the feet hang below the body, a little drawn up. */
const AIR = { lift: 0.06, back: 0.05, rate: 14 } as const
/** Somebody who pushes against a trunk for this long without getting anywhere stands, seconds. */
const STUCK = 0.12
/** Feet further away than this were left behind by a jump to another place. */
const LOST = 1.4

const TURN = 2 * Math.PI
/** The short way round from one direction to another. */
export const turnBetween = (from: number, to: number): number => ((((to - from + Math.PI) % TURN) + TURN) % TURN) - Math.PI

/** Puts one foot in front of the other: a foot on the ground stays where it is until it takes its next step. */
export class Gait {
  private poses: Readonly<Record<Side, Foot>> | null = null
  private hips = 0
  private turning = false
  /** How far the walk had come, in steps, and for how long it has not gone on. */
  private covered = 0
  private waiting = 0

  /** Direction of the hips. They lag behind the view while the player stands. */
  get yaw(): number { return this.hips }

  foot(side: Side): FootPose {
    if (!this.poses) throw new Error('Gait.update has to be called first')
    return this.poses[side]
  }

  /** The foot carries weight, or hangs down in the air: it is not taking a step. */
  stands(side: Side): boolean { return this.poses?.[side].move.type === 'stand' }

  /** How far the right foot is ahead of the left one, metres. */
  get spread(): number { return dot(sub(this.foot('right').at, this.foot('left').at), aheadOf(this.hips)) }

  update(walk: Walk, dt: number): void {
    const speed = Math.hypot(walk.motion.x, walk.motion.z)
    const walking = walk.grounded && speed > WALKING && this.getsOn(walk.stride, dt)
    const lost = !this.poses || SIDES.some((side) => Math.hypot(this.foot(side).at.x - walk.feet.x, this.foot(side).at.z - walk.feet.z) > LOST)
    if (lost) this.hips = walk.yaw
    else this.turnHips(walk, walking, dt)
    if (lost || !this.poses) {
      this.poses = { left: this.home('left', walk), right: this.home('right', walk) }
      return
    }
    const { left, right } = this.poses
    this.poses = !walk.grounded ? { left: this.hang(left, 'left', walk, dt), right: this.hang(right, 'right', walk, dt) }
      : walking ? { left: this.stride(left, 'left', walk, speed), right: this.stride(right, 'right', walk, speed) }
        : this.settle(left, right, walk, dt)
  }

  private getsOn({ count, progress }: Stride, dt: number): boolean {
    const covered = count + progress
    this.waiting = covered === this.covered ? this.waiting + dt : 0
    this.covered = covered
    return this.waiting < STUCK
  }

  private turnHips(walk: Walk, walking: boolean, dt: number): void {
    const off = turnBetween(this.hips, walk.yaw)
    this.turning = Math.abs(off) > (this.turning ? 0.08 : TWIST)
    if (walking || this.turning || !walk.grounded) this.hips += off * ease(TURN_RATE, dt)
  }

  /** Where a foot belongs while the player stands. */
  private home(side: Side, walk: Walk): Foot {
    const [right, ahead, apart] = [rightOf(this.hips), aheadOf(this.hips), signOf(side) * STANCE.apart]
    const [x, z] = [walk.feet.x + right.x * apart + ahead.x * STANCE.ahead, walk.feet.z + right.z * apart + ahead.z * STANCE.ahead]
    return { at: vec3(x, walk.footing(x, z) ?? walk.feet.y, z), yaw: this.hips - signOf(side) * STANCE.outward, tilt: 0, move: STAND }
  }

  private hang(foot: Foot, side: Side, walk: Walk, dt: number): Foot {
    const ahead = aheadOf(this.hips)
    const home = this.home(side, { ...walk, footing: () => null })
    const back = signOf(side) * AIR.back
    const target = add(home.at, vec3(ahead.x * back, AIR.lift, ahead.z * back))
    // Along with the body at once, into the hanging pose slowly.
    return { at: { ...lerp3(foot.at, target, ease(AIR.rate, dt)), y: lerp(foot.at.y, target.y, ease(AIR.rate * 2, dt)) }, yaw: home.yaw, tilt: lerp(foot.tilt, 0.45, ease(AIR.rate, dt)), move: STAND }
  }

  private stride(foot: Foot, side: Side, walk: Walk, speed: number): Foot {
    const { count, progress, length } = walk.stride
    const now = count + progress
    const isNext = SIDES[count % 2] === side
    const landing = count + (isNext ? 1 : 2)
    const running = foot.move.type === 'stride' && foot.move.landing === landing ? foot.move : null
    const behind = dot(sub(walk.feet, foot.at), walk.motion) / speed
    if (!isNext && !running && behind < TRAIL) return { ...foot, tilt: 0, at: foot.move.type === 'stand' ? foot.at : this.grounded(foot.at, walk), move: STAND }
    const move = running ?? { type: 'stride', from: foot.at, yaw: foot.yaw, begun: Math.min(now, landing - 0.1), landing } as const
    const t = clamp01((now - move.begun) / (landing - move.begun))
    const home = this.home(side, walk)
    const way = (landing - now + AHEAD) * length / speed
    const land = this.grounded(vec3(home.at.x + walk.motion.x * way, home.at.y, home.at.z + walk.motion.z * way), walk)
    const flat = lerp3(move.from, land, smoothstep(0, 1, t))
    const lift = Math.sin(t * Math.PI) * (LIFT.least + LIFT.perSpeed * speed)
    return { at: { ...flat, y: flat.y + lift }, yaw: move.yaw + turnBetween(move.yaw, home.yaw) * t, tilt: 0.5 * Math.sin(t * Math.PI) * (1 - 1.6 * t), move }
  }

  private grounded(at: Vec3, walk: Walk): Vec3 { return { ...at, y: walk.footing(at.x, at.z) ?? walk.feet.y } }

  /** Bring the feet below the body again, one after the other. */
  private settle(left: Foot, right: Foot, walk: Walk, dt: number): Readonly<Record<Side, Foot>> {
    const off = (foot: Foot, side: Side): number => {
      const home = this.home(side, walk)
      return Math.max(Math.hypot(home.at.x - foot.at.x, home.at.z - foot.at.z) / SETTLE.distance, Math.abs(turnBetween(foot.yaw, home.yaw)) / SETTLE.angle)
    }
    const busy = (foot: Foot): boolean => foot.move.type !== 'stand'
    const leftFirst = busy(left) || (!busy(right) && off(left, 'left') >= off(right, 'right'))
    const [side, foot, other] = leftFirst ? ['left', left, right] as const : ['right', right, left] as const
    const resting = { ...other, tilt: 0, at: this.grounded(other.at, walk), move: STAND }
    const moved = busy(foot) || off(foot, side) > 1 ? this.settleStep(foot, side, walk, dt) : { ...foot, tilt: 0, at: this.grounded(foot.at, walk) }
    return leftFirst ? { left: moved, right: resting } : { left: resting, right: moved }
  }

  private settleStep(foot: Foot, side: Side, walk: Walk, dt: number): Foot {
    const move = foot.move.type === 'settle' ? foot.move : { type: 'settle', from: foot.at, yaw: foot.yaw, time: 0 } as const
    const time = move.time + dt
    const home = this.home(side, walk)
    if (time >= SETTLE.seconds) return home
    const t = time / SETTLE.seconds
    const flat = lerp3(move.from, home.at, smoothstep(0, 1, t))
    return { at: { ...flat, y: flat.y + Math.sin(t * Math.PI) * SETTLE.lift }, yaw: move.yaw + turnBetween(move.yaw, home.yaw) * t, tilt: 0, move: { ...move, time } }
  }
}
