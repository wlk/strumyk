import { add, clamp, clamp01, dot, ease, length, lerp, lerp3, moveToward, pulled, scale, smoothstep, sub, turnBetween, vec3, type Vec3 } from '../core/math'
import { hipsFor, isBackwards, turnOf } from './facing'
import { footholdAt, footholdToward, upTo, type Foothold, type Footing } from './foothold'
import { tiltInTheAir, tiltOnGround, type Rolling } from './footRoll'
import { aheadOf, rightOf } from './head'
import { raisedFoot, type Climb } from './ontoTrunk'
import type { Seated } from './sitting'
import { signOf, SIDES, TOES, type Side } from './skeleton'
import { broughtTo, redirected, swungAt, wayBetween, type Swung, type Way } from './stepOver'
import { runningAt, type Stride } from './sway'
import { CHEST_ALONG, feetBehind, leanBehind, NECK_BEHIND } from './trunk'
import { besideEachOther } from './uncrossed'

export type { Stride } from './sway'

/** Feet below a body that bends far ahead, metres. */
export interface Lunge {
  /** Somebody who stands puts this foot forward. */
  readonly side: Side
  readonly by: Vec3
  /** For a walker both feet are so far ahead of the usual place. */
  readonly both: Vec3
}

export interface Walk {
  /** Point between the feet. */
  readonly feet: Vec3
  readonly yaw: number
  /** Metres per second. */
  readonly motion: Vec3
  readonly grounded: boolean
  readonly stride: Stride
  /** What a foot can stand on near the player. */
  readonly footing: Footing
  readonly lunge: Lunge | null
  /** 0..1: how far they have gone down to crouch. */
  readonly crouch?: number
  /** Up onto a trunk. */
  readonly climb?: Climb | null
  readonly kick?: KickingLeg | null
  /** On the way down to a seat, on it, or on the way up. */
  readonly seat?: Seated | null
}
/** This leg kicks. The other one has to carry the body meanwhile: where it is, or `onto` this spot, where it comes down first. */
export interface KickingLeg { readonly side: Side; readonly onto: Vec3 | null }

/** `at` is the point below the ankle on which a flat foot stands. In the air: raised by the room between ground and boot. */
export interface FootPose extends Foothold {
  readonly yaw: number
  /** Toes down (+) or up (-), compared with the slope, radians. */
  readonly tilt: number
  /** Room between the boot and the ground, metres. */
  readonly lifted: number
}
type Move =
  | { readonly type: 'stand' }
  /** On the ground, but turning around its ball. */
  | { readonly type: 'pivot' }
  /** Hanging down in the air. */
  | { readonly type: 'hang' }
  /** On the way down to where it will stand: after a jump, or when a step had to end early. */
  | { readonly type: 'land'; readonly to: Foothold }
  /** A step of the walk, driven by the distance that is covered: `begun` and `landing` count steps, `time` is a share of what is between. The way soon leads to the `goal`. */
  | { readonly type: 'stride'; readonly time: number; readonly way: Way; readonly goal: Foothold; readonly yaw: number; readonly begun: number; readonly landing: number }
  /** Busy with a kick: this is only where the foot comes from, and goes back to. It comes down there. */
  | { readonly type: 'kick'; readonly to: Foothold }
  /** Up from `from` onto a trunk. */
  | { readonly type: 'climb'; readonly from: Vec3; readonly yaw: number }
  /** Hanging down from a seat that is too high for it. */
  | { readonly type: 'dangle' }
  /** A small step on the spot, driven by time. `departure`: how fast the foot is on this way when it begins, 1 is the average. */
  | { readonly type: 'settle'; readonly way: Way; readonly yaw: number; readonly time: number; readonly seconds: number; readonly departure: number }
interface Foot extends FootPose { readonly move: Move }

const NO_SHIFT = vec3(0, 0, 0)
const STILL: Readonly<Record<Side, Vec3>> = { left: NO_SHIFT, right: NO_SHIFT }
const STAND: Move = { type: 'stand' }
const PIVOT: Move = { type: 'pivot' }
const HANG: Move = { type: 'hang' }
const DANGLE: Move = { type: 'dangle' }
/**
 * Half the distance between the feet, standing and walking, how far they stand ahead of the middle of the body, and how far the toes point
 * outward: more for somebody who crouches, whose knees do that as well. Metres, radians.
 */
const STANCE = { apart: 0.1, walking: 0.068, ahead: -0.05, outward: 0.12, crouched: 0.45 } as const
/** Whoever crouches steps up no higher than this, metres above the middle between the feet: the hips are not much further up. */
const LOW_STEP = 0.2
/** Slower than this the feet stand, and follow in small steps, m/s. A step of a slow walk takes too long for somebody who bends far ahead. */
export const WALKING = { from: 0.25, bent: 0.5 } as const
/**
 * How long a foot stays on the ground, counted in steps, and how far ahead of the hips it lands. More than one step means
 * that both feet are on the ground for a while, less means that both are in the air.
 */
const TIMING = { walking: { ground: 1.16, ahead: 0.49 }, backwards: { ground: 1.12, ahead: 0.62 }, running: { ground: 0.6, ahead: 0.24 } } as const
/** Uphill the feet land further ahead of the body and leave the ground earlier behind it, downhill the other way round: metres for a slope of 1, which is the steepest that counts. */
const SLOPING = 0.4
/** A walker sets the foot down softly. That of a runner comes down as fast as the body goes: slope of the way at its end. */
const ARRIVAL = { walking: 0.3, running: 0.75 } as const
/** For less than this part of a step no foot leaves the ground any more: it waits for the next one. */
const LATE = 0.4
/**
 * Where a foot is going changes when the walker turns, or is stopped by a trunk, but no faster than this: m/s, and more for every m/s of the walk.
 * One that would not get there in time `hurries`: after a sudden turn round it came down so far away that it did not reach the ground.
 */
const NEW_GOAL = { least: 1.2, perSpeed: 1.2, hurries: 5 } as const
/**
 * Nobody changes their mind any more about where a foot lands if it would get there less than so many `seconds` before that: or it came
 * down halfway to another step of the stairs. But whoever goes somewhere else, more than `near` away, takes the foot along. Metres.
 */
const DECIDED = { seconds: 0.03, near: 0.75 } as const
/** A foot that is left further behind than this follows before it is its turn, metres. Legs reach no further. */
const TRAIL = 0.62
/**
 * Room between the boot and the ground: walking, more for every m/s, and for a runner, whose heel comes up behind. Metres.
 * A runner's foot is highest a little before the middle of its way: the smaller `early`, the sooner.
 */
const LIFT = { least: 0.03, perSpeed: 0.014, running: 0.2, early: 0.8 } as const
/** A small step: how long it takes, and what is too far away or turned too far to do without one. A leg that is folded already has only the share `low` of that room. */
const SETTLE = { seconds: 0.28, distance: 0.09, angle: 0.45, lift: 0.05, tilt: 0.4, low: 0.4 } as const
/** The step that a walker still makes before one leg kicks: it is over when that leg begins to swing forward, seconds. */
export const LAST_STEP = 0.17
/** The leg that will kick pushes the body off for that: its foot is so steep, on the toes, when it is so far behind the body, and leaves the ground there. Radians, metres. */
const PUSH_OFF = { tilt: 0.9, behind: 0.4 } as const
/** A foot that is in the air already goes on with it, but never so fast that it would have to come back, see `departure`. */
const FASTEST_DEPARTURE = 2.5
/** The hips follow the view when it turns further than this, and stop when they are this close to it: radians. */
const TWIST = { from: 0.6, until: 0.08 } as const
/** The feet of a walker follow the weight of the body, per second. */
const SHIFT_RATE = 6
/** A back that is twisted further than this between the eyes and the hips waits for no foot any more: the hips go along. Radians. */
const MOST_TWIST = 2
/**
 * No foot lands closer than this beside the other one, seen from where the hips are turning to, or even beyond it: whoever changes
 * the way at once steps around the foot that stands, but no further aside than `most`. Metres.
 */
const AROUND = { apart: 0.1, most: 0.45 } as const
/**
 * Hips that are closer than this to where they are turning are in an ordinary bend of the way, radians: there nothing holds them
 * back, although the foot on the inside of the bend is behind the other one for a moment.
 */
const BEND = 0.45
/**
 * Feet that are in the way hold the hips back no longer than a step takes, seconds. After that the hips turn across them, and the
 * next step sets it right: otherwise feet that never get out of the way would be crossed with every step, for as long as the walk lasts.
 */
const PATIENCE = 0.4
/**
 * In the air the feet hang below the body, a little drawn up, one a little ahead of the other, with the toes down: metres, radians and
 * per second. Whoever falls this fast, m/s, stretches the legs toward the ground. If it is too far away to be found, there is this much `room`.
 */
const AIR = { lift: 0.06, apart: 0.05, tilt: 0.45, rate: 14, falling: 2, room: 0.5 } as const
/**
 * But a jump on the way is a long step, all the more up to this speed, m/s: the foot that lands next reaches ahead, though not so far that
 * it would land on a stretched leg, and the other one stays behind with the heel up. Metres and radians.
 */
const LEAP = { speed: 1.5, ahead: 0.24, behind: 0.32, heelUp: 0.14, tilt: 1 } as const
/** A foot that hangs behind the body when the other one lands does not come down once more, although a walker has both on the ground for a while: in steps. */
const LEFT_ALREADY = 0.9
/**
 * The foot of a leg that kicks goes back to its place below the body, a little above the ground: metres, and per second. For a walker
 * that is so much further ahead as they come in this time, seconds, but no more than `most`: they slow down.
 */
const BACK = { lift: 0.015, rate: 14, ahead: 0.25, most: 0.18 } as const
const UP_A_LITTLE = vec3(0, BACK.lift, 0)
/** No leg is twisted further away from the hips than this, outward and inward, radians: a foot on the ground turns around its ball then. */
const TWISTED = { outward: 0.75, inward: 0.5 } as const
/**
 * No foot turns faster than this, radians per second, nor goes up and down, or along the ground, faster than this, m/s, and more
 * for every m/s of the walk. Feet on the way up onto a trunk are as fast as those of somebody who walks with a speed of `climbing`.
 */
const FASTEST = { roll: 16, lift: 4, swing: 6, perSpeed: 2, climbing: 1.5 } as const
/** The heel of a foot that comes to rest goes down this fast, radians per second. */
const HEEL_RATE = 7
/**
 * The boots of somebody who sits are further apart, and closer to where they belong than those of somebody who stands: right behind them is
 * the seat. Those that hang leave the ground after this share of the way down, with the toes a little down. Metres, radians, per second.
 */
const SEATED = { apart: 0.125, distance: 0.05, leave: 0.6, tilt: 0.3, rate: 9 } as const
/**
 * Whoever sits down turns their back to the seat, no faster than this, radians per second. If it is nearly as far either way they turn the way
 * the view does: the head must not go one way and the hips the other.
 */
const TURNING_BACK = { fastest: 6.5, eitherWay: 2 } as const
/** Somebody who stands in front of a trunk climbs with this foot first. */
const LEADING: Side = 'right'
/** Feet further away than this were left behind by a jump to another place. */
const LOST = 1.8

/** The foot that lands when so many steps are complete: the left one with the first step, the right one with the second. */
export const landingAt = (count: number): Side => (count % 2 === 1 ? 'left' : 'right')

const timing = (what: 'ground' | 'ahead', forward: number, running: number): number =>
  lerp(lerp(TIMING.walking[what], TIMING.backwards[what], Math.max(0, -forward)), TIMING.running[what], running)

const besideMiddle = (side: Side, feet: Vec3, yaw: number, apart: number, ahead: number): Vec3 =>
  add(feet, add(scale(rightOf(yaw), signOf(side) * apart), scale(aheadOf(yaw), ahead)))
/** Where a foot is while its owner stands and looks in this direction. */
export const standingAt = (side: Side, feet: Vec3, yaw: number): Vec3 => besideMiddle(side, feet, yaw, STANCE.apart, STANCE.ahead)

/** Puts one foot in front of the other: a foot on the ground stays where it is until it takes its next step. */
export class Gait {
  private poses: Readonly<Record<Side, Foot>> | null = null
  private hips = 0
  private turning = false
  /** Where the hips of somebody on the way are turning to. */
  private heading = 0
  /** How far the hips would be turned away from the view by now if no foot held them back, radians: the chest goes along with that. */
  private aside = 0
  /** For so long the feet have held the hips back, seconds. */
  private waited = 0
  /** Where they looked a moment ago, and how far the view has turned since without the hips: radians that the hips still owe it. */
  private viewed: number | null = null
  private owed = 0
  /** How far the feet of a walker are ahead of their usual place. */
  private shift = NO_SHIFT
  /** The same for everybody who crouches. */
  private crouch = 0
  /** Where the walk leads: the last point between the feet, how far it has gone on from there, and how steep the way is, up (+) or down (-). */
  private before: Vec3 | null = null
  private gone = NO_SHIFT
  private rise = 0
  /** How fast each foot moves, and how fast seen from the body, m/s. */
  private speeds: Readonly<Record<Side, Vec3>> = STILL
  private drift: Readonly<Record<Side, Vec3>> = STILL
  /** The foot that goes up onto a trunk first. */
  private leading: Side | null = null

  /** Direction of the hips. They lag behind the view while the player stands. */
  get yaw(): number { return this.hips }

  get isPlaced(): boolean { return this.poses !== null }

  /**
   * How far the chest is turned away from this view, radians: it goes part of the way with hips that are turned toward the way of a
   * walker, but not with hips that only lag behind a view that turns.
   */
  chestAside(yaw: number): number {
    const hips = turnBetween(yaw, this.hips)
    return hips * this.aside > 0 ? Math.sign(hips) * Math.min(Math.abs(hips), Math.abs(this.aside)) * CHEST_ALONG : 0
  }

  foot(side: Side): FootPose {
    if (!this.poses) throw new Error('Gait.update has to be called first')
    return this.poses[side]
  }

  /** Where a foot can carry weight, seen from the middle of the body. A walker (1) is always on the way from one foot to the other. */
  carries(side: Side, feet: Vec3, yaw: number, walking: number): Vec3 {
    return lerp3(sub(this.foot(side).at, feet), add(add(scale(aheadOf(this.hips), STANCE.ahead), this.bentBack(yaw)), this.shift), walking)
  }

  /** The foot is not taking a step: it carries weight, or hangs down in the air. */
  stands(side: Side): boolean {
    const type = this.poses?.[side].move.type
    return type === 'stand' || type === 'hang'
  }

  /** The foot is on the ground, or comes down at the end of a jump. */
  lands(side: Side): boolean {
    const type = this.poses?.[side].move.type
    return type === 'stand' || type === 'land'
  }

  update(whole: Walk, dt: number): void {
    const walk = whole.crouch ? { ...whole, footing: upTo(whole.footing, whole.feet.y + LOW_STEP / whole.crouch) } : whole
    const speed = Math.hypot(walk.motion.x, walk.motion.z)
    const moving = speed > (walk.lunge ? WALKING.bent : WALKING.from)
    const walking = walk.grounded && moving
    this.shift = lerp3(this.shift, walk.lunge?.both ?? NO_SHIFT, ease(SHIFT_RATE, dt))
    this.crouch = walk.crouch ?? 0
    this.feelSlope(walk, walking, dt)
    const lost = !this.poses || SIDES.some((side) => Math.hypot(this.foot(side).at.x - walk.feet.x, this.foot(side).at.z - walk.feet.z) > LOST)
    if (lost) this.hips = walk.seat?.yaw ?? walk.yaw
    else if (walk.seat) this.turnBack(walk, walk.seat, dt)
    else this.turnHips(walk, moving, dt)
    if (lost || !this.poses) {
      this.poses = { left: this.home('left', walk), right: this.home('right', walk) }
      this.speeds = this.drift = STILL
      return
    }
    const { left, right } = this.poses
    // A foot that is in the air is on its way already.
    this.leading = walk.climb ? this.leading ?? SIDES.find((side) => !this.stands(side)) ?? LEADING : null
    const next = walk.climb ? { left: this.climb(left, 'left', walk, walk.climb, dt), right: this.climb(right, 'right', walk, walk.climb, dt) }
      : !walk.grounded ? { left: this.hang(left, 'left', walk, dt), right: this.hang(right, 'right', walk, dt) }
      : walk.kick ? this.balance(left, right, walk, walk.kick, dt)
      : walk.seat && dangles(walk.seat) ? { left: this.dangle(left, 'left', walk, dt), right: this.dangle(right, 'right', walk, dt) }
      : walking ? { left: this.stride(left, 'left', walk, speed, dt), right: this.stride(right, 'right', walk, speed, dt) }
        : this.settle(left, right, walk, dt)
    this.poses = { left: this.untwisted('left', rolledFrom(left, next.left, dt), walk, dt), right: this.untwisted('right', rolledFrom(right, next.right, dt), walk, dt) }
    if (dt > 0) this.feelFeet({ left, right }, this.poses, dt)
  }
  private feelFeet(before: Readonly<Record<Side, Foot>>, now: Readonly<Record<Side, Foot>>, dt: number): void {
    const speedOf = (side: Side): Vec3 => scale(sub(now[side].at, before[side].at), 1 / dt)
    const body = scale(this.gone, 1 / dt)
    this.speeds = { left: speedOf('left'), right: speedOf('right') }
    this.drift = { left: sub(this.speeds.left, body), right: sub(this.speeds.right, body) }
  }

  /** The feet of somebody who turns quickly go along. */
  private untwisted(side: Side, foot: Foot, walk: Walk, dt: number): Foot {
    const outward = signOf(side) * turnBetween(foot.yaw, this.hips)
    if (outward >= -TWISTED.inward && outward <= TWISTED.outward) return foot
    const yaw = this.hips - signOf(side) * clamp(outward, -TWISTED.inward, TWISTED.outward)
    if (foot.move.type !== 'stand' && foot.move.type !== 'pivot') return { ...foot, yaw }
    const at = add(foot.at, scale(sub(aheadOf(foot.yaw), aheadOf(yaw)), TOES.ahead))
    // Next to a trunk the heel may swing over the wood. Whoever climbs leaves the ground anyway.
    return walk.climb ? { ...foot, at, yaw } : { ...notAbrupt(foot, { ...foot, ...standingOn(at, yaw, walk) }, 0, dt), yaw, move: PIVOT }
  }

  private feelSlope({ feet, grounded }: Walk, walking: boolean, dt: number): void {
    const { x, y, z } = this.before ?? feet
    const far = Math.hypot(feet.x - x, feet.z - z)
    // The body gets onto an edge at once, its feet do not. Nothing but a fall is faster than they are.
    const most = FASTEST.lift * dt
    this.gone = vec3(feet.x - x, clamp(feet.y - y, grounded ? -most : -Infinity, most), feet.z - z)
    this.before = feet
    this.rise = lerp(this.rise, walking && far > 1e-6 ? clamp((feet.y - y) / far, -1, 1) : 0, ease(SHIFT_RATE, dt))
  }

  private turnHips(walk: Walk, moving: boolean, dt: number): void {
    // Seen from the view: from one side to the other the hips turn past the front, and never past the back.
    const turned = turnBetween(walk.yaw, this.hips)
    // Whoever kicks something, climbs onto it or bends down for it faces it: the back bends toward it, and no leg is turned away below the body.
    const toward = moving && !walk.kick && !walk.climb && !walk.lunge ? this.sideways(walk) : 0
    this.aside += turnOf(toward - this.aside, dt)
    this.heading = walk.yaw + toward
    const off = toward - turned
    // Whoever stops turns the hips back to where they look, and whoever steps toward something, or kicks it, turns them there.
    this.turning = moving || !!walk.kick || Math.abs(off) > (this.turning || walk.lunge ? TWIST.until : TWIST.from)
    // Hips that follow a view that has turned do not wait for the feet, as they never did: those go along. Only a turn toward another way does.
    this.owed = within(this.owed + (this.viewed === null ? 0 : turnBetween(this.viewed, walk.yaw)), off)
    this.viewed = walk.yaw
    const turn = this.turning || !walk.grounded ? turnOf(off, dt) : 0
    const wanted = this.hips + turn
    const isFar = walk.grounded && !walk.climb && Math.abs(turnBetween(wanted, this.heading)) > BEND
    const held = isFar && this.waited < PATIENCE ? this.uncrossed(this.hips + within(this.owed, turn), wanted) : wanted
    this.waited = isFar ? this.waited + (held === wanted ? 0 : dt) : 0
    const next = Math.abs(turnBetween(walk.yaw, held)) > MOST_TWIST ? wanted : held
    this.owed -= within(next - this.hips, this.owed)
    this.hips = next
  }

  /** Whoever sits down turns their back to the seat, and later looks around without the hips. */
  private turnBack(walk: Walk, seat: Seated, dt: number): void {
    const direct = turnBetween(this.hips, seat.yaw)
    const isAgainst = Math.abs(direct) > TURNING_BACK.eitherWay && direct * turnBetween(walk.yaw, seat.yaw) < 0
    const off = isAgainst ? direct - Math.sign(direct) * 2 * Math.PI : direct
    this.hips += clamp(turnOf(off, dt), -TURNING_BACK.fastest * dt, TURNING_BACK.fastest * dt)
    this.viewed = walk.yaw
    this.aside = this.owed = this.waited = 0
    this.turning = true
  }

  /** How far the hips turn away from the view, toward the way that is walked. The step counter says which way round, for everybody who draws this walker. */
  private sideways({ yaw, motion, stride }: Walk): number {
    const way = turnBetween(yaw, Math.atan2(-motion.x, -motion.z))
    return hipsFor(way, isBackwards(way, stride.backwards ?? false))
  }
  /** From the left foot to the right one: where they are going, and where they are. */
  private between({ left, right }: Readonly<Record<Side, Foot>>): readonly Vec3[] { return [sub(placeOf(right), placeOf(left)), sub(right.at, left.at)] }

  /**
   * As far on the way from one direction of the hips to another as the feet allow: nobody turns the hips across their own legs. That
   * goes for where the feet are and for where they are going. Feet that are crossed already, after a sudden change of the way, only
   * let the hips turn back.
   */
  private uncrossed(from: number, to: number): number {
    return this.poses ? this.between(this.poses).reduce((turned, between) => besideEachOther(between, from, turned), to) : to
  }

  /** Where a foot belongs below the body. */
  private below(side: Side, walk: Walk, apart: number, ahead: number): Vec3 { return besideMiddle(side, walk.feet, this.hips, apart, ahead) }

  private outward(side: Side): number { return this.hips - signOf(side) * lerp(STANCE.outward, STANCE.crouched, this.crouch) }

  /** Where a foot belongs while the player stands or sits. */
  private home(side: Side, walk: Walk): Foot {
    const { seat = null } = walk
    const apart = seat ? lerp(STANCE.apart, SEATED.apart, seat.share) : STANCE.apart
    const [below, yaw] = [this.below(side, walk, apart, STANCE.ahead - feetBehind(this.crouch, 0)), this.outward(side)]
    if (seat && dangles(seat)) return { at: below, yaw, tilt: SEATED.tilt * smoothstep(SEATED.leave, 1, seat.share), slope: 0, lifted: this.roomBelow(below, walk), move: DANGLE }
    const hold = footholdToward(walk.footing, walk.lunge?.side === side ? add(below, walk.lunge.by) : below, below, yaw, walk.feet.y)
    return { ...hold, yaw, tilt: 0, lifted: 0, move: STAND }
  }

  private roomBelow({ x, y, z }: Vec3, { footing }: Walk): number { return Math.max(0, y - (footing(x, z) ?? y - AIR.room)) }

  /** Down from a high seat, along with the body until it sits. */
  private dangle(foot: Foot, side: Side, walk: Walk, dt: number): Foot {
    const home = this.home(side, walk)
    const at = this.along(foot, this.drift[side], home.at, SEATED.rate, dt)
    const to = (before: number, wanted: number): number => lerp(before, wanted, ease(SEATED.rate, dt))
    return { ...home, at, tilt: to(foot.tilt, home.tilt), slope: to(foot.slope, 0), lifted: this.roomBelow(at, walk) }
  }

  /** In the air. The boot gets ready for the ground below it, and does not go into the bank that a jump leads up to. */
  private hang(foot: Foot, side: Side, walk: Walk, dt: number): Foot {
    const speed = Math.hypot(walk.motion.x, walk.motion.z)
    const [leaping, falling] = [clamp01(speed / LEAP.speed), clamp01(-walk.motion.y / AIR.falling)]
    const isNext = landingAt(walk.stride.count + 1) === side
    const drawnUp = lerp(AIR.lift, isNext ? AIR.lift : LEAP.heelUp, leaping) * (isNext ? 1 - falling : 1 - falling * (1 - leaping))
    const below = this.below(side, walk, STANCE.apart, STANCE.ahead + signOf(side) * AIR.apart - feetBehind(this.crouch, 0))
    const goal = add(leaping > 0 ? lerp3(below, this.leapsTo(side, walk, speed, isNext), leaping) : below, vec3(0, drawnUp, 0))
    // The body goes up at once. A foot that is on the ground stays there until the leg is stretched.
    const drift = foot.move.type === 'hang' ? this.drift[side] : sub(this.drift[side], vec3(0, walk.motion.y, 0))
    const [at, yaw] = [this.along(foot, drift, goal, AIR.rate, dt), this.outward(side)]
    const ground = footholdAt(walk.footing, at, yaw)
    const to = (before: number, wanted: number): number => lerp(before, wanted, ease(AIR.rate, dt))
    return {
      at: ground ? { ...at, y: Math.max(at.y, ground.at.y) } : at, yaw, tilt: to(foot.tilt, lerp(AIR.tilt, isNext ? AIR.tilt * (1 - falling) : LEAP.tilt, leaping)),
      slope: to(foot.slope, ground?.slope ?? 0), lifted: liftedBy(foot, at, ground ? Math.max(0, at.y - ground.at.y) : AIR.room, dt), move: HANG,
    }
  }
  /** Where a foot is in the long step of a jump, seen from above. */
  private leapsTo(side: Side, walk: Walk, speed: number, isNext: boolean): Vec3 {
    const direction = { x: walk.motion.x / speed, y: 0, z: walk.motion.z / speed }
    const forward = clamp(dot(direction, aheadOf(this.hips)), -1, 1)
    const at = this.onTheMove(side, walk, forward * speed, scale(direction, isNext ? LEAP.ahead : -LEAP.behind))
    // A jump to the side does not cross the legs.
    const outward = scale(rightOf(this.hips), signOf(side))
    return add(at, scale(outward, Math.max(0, STANCE.walking - dot(sub(at, walk.feet), outward))))
  }
  /** Along with the body toward a goal, from the place and with the speed that the foot has, seen from the body. */
  private along(foot: Foot, drift: Vec3, goal: Vec3, rate: number, dt: number): Vec3 {
    const from = add(foot.at, this.gone)
    const on = (axis: 'x' | 'y' | 'z'): number => pulled({ at: from[axis], speed: drift[axis] }, goal[axis], rate, dt).at
    return vec3(on('x'), on('y'), on('z'))
  }

  /** On one leg: where it stands, or where it comes down. Until then the one that will kick stays on the ground. */
  private balance(left: Foot, right: Foot, walk: Walk, { side: kicks, onto }: KickingLeg, dt: number): Readonly<Record<Side, Foot>> {
    const kicksLeft = kicks === 'left'
    const other = this.held(kicksLeft ? right : left, kicksLeft ? 'right' : 'left', walk, onto, dt)
    const foot = kicksLeft ? left : right
    const pushing = other.move.type === 'settle' && this.stands(kicks) ? this.pushOff(foot, walk, dt) : null
    const kicking = pushing ?? this.back(foot, kicks, walk, dt)
    return kicksLeft ? { left: kicking, right: other } : { left: other, right: kicking }
  }
  private pushOff(foot: Foot, walk: Walk, dt: number): Foot | null {
    const [ahead, off] = [aheadOf(this.hips), sub(walk.feet, foot.at)]
    if (Math.hypot(off.x, off.z) > PUSH_OFF.behind) return null
    const forward = clamp01(dot(walk.motion, ahead) / Math.max(1e-6, Math.hypot(walk.motion.x, walk.motion.z)))
    const behind = clamp01(dot(off, ahead) / PUSH_OFF.behind)
    return putDown(foot, standingOn(foot.at, foot.yaw, walk), PUSH_OFF.tilt * behind * behind * forward, 0, dt)
  }
  private held(foot: Foot, side: Side, walk: Walk, onto: Vec3 | null, dt: number): Foot {
    if (!onto) return resting(foot, walk, dt)
    const yaw = this.outward(side)
    const there = footholdToward(walk.footing, onto, this.below(side, walk, STANCE.walking, 0), yaw, walk.feet.y)
    const way = sub(there.at, foot.at)
    const far = Math.hypot(way.x, way.z)
    if (this.stands(side) && far < SETTLE.distance) return resting(foot, walk, dt)
    const speed = add(this.drift[side], walk.motion)
    const departure = clamp(((speed.x * way.x + speed.z * way.z) * LAST_STEP) / Math.max(SETTLE.distance, far) ** 2, 0, FASTEST_DEPARTURE)
    return settleStep(foot, this.speeds[side], { ...there, yaw, tilt: 0, lifted: 0, move: STAND }, walk, dt, { seconds: LAST_STEP, departure })
  }
  private back(foot: Foot, side: Side, walk: Walk, dt: number): Foot {
    const lead = scale({ ...walk.motion, y: 0 }, Math.min(BACK.ahead, BACK.most / Math.max(1e-6, Math.hypot(walk.motion.x, walk.motion.z))))
    const { at, slope } = this.home(side, { ...walk, feet: add(walk.feet, lead) })
    const to = (before: number, wanted: number): number => lerp(before, wanted, ease(BACK.rate, dt))
    return { at: this.along(foot, this.drift[side], add(at, UP_A_LITTLE), BACK.rate, dt), yaw: this.outward(side), tilt: to(foot.tilt, 0), slope: to(foot.slope, slope), lifted: to(foot.lifted, BACK.lift), move: { type: 'kick', to: { at, slope } } }
  }

  /** One foot after the other goes up. In between the other one carries the body, or the hands do. */
  private climb(foot: Foot, side: Side, walk: Walk, climb: Climb, dt: number): Foot {
    if (foot.move.type === 'stand' && length(sub(foot.at, climb.spots[side])) < 1e-6) return foot
    const { from, yaw } = foot.move.type === 'climb' ? foot.move : { from: foot.at, yaw: foot.yaw }
    const { at, tilt, share } = raisedFoot(climb, side, side === this.leading, from, foot.yaw)
    // Whoever was in the middle of a step puts that foot down first. One that stands stays there: from further up the ground looks different.
    if (share <= 0) return { ...(foot.move.type === 'stand' ? foot : resting(foot, walk, dt)), tilt }
    if (share >= 1) return { at, yaw: this.outward(side), tilt, slope: 0, lifted: 0, move: STAND }
    const ground = walk.footing(at.x, at.z)
    // Next to the trunk no ground is known, and a foot that is nearly there has no room left.
    const room = Math.min(ground === null ? foot.lifted : Math.max(0, at.y - ground), length(sub(at, climb.spots[side])))
    return {
      ...notAbrupt(foot, { at, slope: leveled(foot, dt) }, FASTEST.climbing, dt), tilt, yaw: yaw + turnBetween(yaw, this.outward(side)) * share,
      lifted: liftedBy(foot, at, room, dt), move: { type: 'climb', from, yaw },
    }
  }

  private stride(foot: Foot, side: Side, walk: Walk, speed: number, dt: number): Foot {
    const { count, progress } = walk.stride
    const now = count + progress
    const landed = landingAt(count) === side ? count : count - 1
    const landing = landed + 2
    const running = runningAt(speed)
    const direction = { x: walk.motion.x / speed, y: 0, z: walk.motion.z / speed }
    const forward = clamp(dot(direction, aheadOf(this.hips)), -1, 1)
    const rolling: Rolling = { running, forward, effort: clamp01(speed) }
    const onItsWay = foot.move.type === 'stride' && foot.move.landing === landing ? foot.move : null
    const ground = foot.move.type === 'hang' ? Math.min(LEFT_ALREADY, timing('ground', forward, running)) : timing('ground', forward, running)
    const isLate = landing - now < LATE
    const isLeft = dot(sub(walk.feet, foot.at), direction) > 0 && Math.hypot(walk.feet.x - foot.at.x, walk.feet.z - foot.at.z) > TRAIL
    if (!onItsWay && (isLate || now < landed + ground) && !isLeft) {
      // After a jump it comes down with the body. The leg that did it faster would be stretched for a blink, and bent again.
      const jumped = foot.move.type === 'hang' || foot.move.type === 'land'
      return putDown(foot, landedAt(foot, walk), isLate ? 0 : tiltOnGround((now - landed) / ground, rolling), jumped ? 0 : speed, dt)
    }
    const turned = this.outward(side)
    const [left, most] = [((landing - now) * walk.stride.length) / speed, NEW_GOAL.least + NEW_GOAL.perSpeed * speed]
    const wanted = this.landsAt(side, walk, forward * speed, scale(direction, (landing - now + timing('ahead', forward, running)) * walk.stride.length + this.rise * SLOPING))
    const isTooFar = (goal: Foothold): boolean => levelDistance(goal, onItsWay!.way.to) > most * Math.max(0, left - DECIDED.seconds)
    const isDecided = onItsWay !== null && isTooFar(wanted) && !isTooFar(onItsWay.goal) && levelDistance(wanted, onItsWay.goal) < DECIDED.near
    const goal = isDecided ? onItsWay.goal : wanted
    const { way: before, yaw, begun, time } = onItsWay ?? { way: wayBetween(walk.footing, foot, goal, turned), yaw: foot.yaw, begun: now, time: 0 }
    const needed = dt > 0 ? levelDistance(goal, before.to) / Math.max(dt, left - DECIDED.seconds) : 0
    const way = redirected(walk.footing, before, nearerTo(goal, before.to, Math.max(most, Math.min(needed, NEW_GOAL.hurries)) * dt, turned, walk), turned)
    const t = clamp01((now - begun) / (landing - begun))
    const swung = (share: number): Swung => swungAt(way, share, liftOf(share, speed, running), lerp(ARRIVAL.walking, ARRIVAL.running, running), foot.at)
    return {
      ...notAbrupt(foot, broughtTo(walk.footing, foot.at, this.speeds[side], swung(time), swung(t), foot.yaw, dt), speed, dt), yaw: yaw + turnBetween(yaw, turned) * t, tilt: tiltInTheAir(t, rolling),
      move: { type: 'stride', time: t, way, goal, yaw, begun, landing },
    }
  }

  /** Where a step ends if the body goes on like this, `further` than it is now. */
  private landsAt(side: Side, walk: Walk, forward: number, further: Vec3): Foothold {
    const below = add(this.below(side, walk, STANCE.walking, 0), this.bentBack(walk.yaw))
    return footholdToward(walk.footing, this.around(side, this.onTheMove(side, walk, forward, further)), below, this.outward(side), walk.feet.y)
  }
  /** The place for a foot that does not land across the other one: after a sudden change of the way it steps around it instead. */
  private around(side: Side, at: Vec3): Vec3 {
    if (!this.poses) return at
    const outward = scale(rightOf(this.heading), signOf(side))
    const missing = AROUND.apart - dot(sub(at, placeOf(this.poses[side === 'left' ? 'right' : 'left'])), outward)
    return missing > 0 ? add(at, scale(outward, Math.min(missing, AROUND.most))) : at
  }
  /** So much `further` than the place of a foot below somebody who walks with this speed: below the hips, which hang below the neck, wherever they are turned. */
  private onTheMove(side: Side, walk: Walk, forward: number, further: Vec3): Vec3 {
    const below = add(this.below(side, walk, STANCE.walking, -leanBehind(forward)), add(scale(aheadOf(walk.yaw), -NECK_BEHIND), this.bentBack(walk.yaw)))
    return add(add(below, this.shift), further)
  }
  /**
   * The feet of a walker who crouches are further back, below the hips. A back bends where the chest looks, between the view and
   * the hips, and so the hips are behind the head in that direction.
   */
  private bentBack(yaw: number): Vec3 { return scale(aheadOf(yaw + this.chestAside(yaw)), -feetBehind(this.crouch, 1)) }

  /** Bring the feet below the body again, one after the other. */
  private settle(left: Foot, right: Foot, walk: Walk, dt: number): Readonly<Record<Side, Foot>> {
    const homes = { left: this.home('left', walk), right: this.home('right', walk) }
    const near = walk.seat ? SEATED.distance : SETTLE.distance
    const off = (foot: Foot, side: Side): number => {
      const home = homes[side]
      return Math.max(Math.hypot(home.at.x - foot.at.x, home.at.z - foot.at.z) / near, Math.abs(turnBetween(foot.yaw, home.yaw)) / SETTLE.angle)
    }
    const busy = (foot: Foot): boolean => foot.move.type === 'settle' || foot.move.type === 'stride'
    // The foot that has to go forward does that before the other one comes back: the weight of a bent body is on it.
    const urgent = (foot: Foot, side: Side): number => (walk.lunge?.side === side && off(foot, side) > 1 ? Infinity : off(foot, side))
    const leftFirst = busy(left) || (!busy(right) && urgent(left, 'left') >= urgent(right, 'right'))
    const [side, foot, other] = leftFirst ? ['left', left, right] as const : ['right', right, left] as const
    const moved = busy(foot) || off(foot, side) > 1 ? settleStep(foot, this.speeds[side], homes[side], walk, dt) : resting(foot, walk, dt)
    return leftFirst ? { left: moved, right: resting(other, walk, dt) } : { left: resting(other, walk, dt), right: moved }
  }
}

/** The boots do not reach the ground any more. */
const dangles = ({ hangs, share }: Seated): boolean => hangs && share > SEATED.leave
/** As much of a turn as goes the same way round as `most`, and no further than that: radians. */
const within = (turn: number, most: number): number => clamp(turn, Math.min(0, most), Math.max(0, most))
/** Where a foot stands, or where it is going to stand. */
const placeOf = ({ at, move }: Foot): Vec3 =>
  (move.type === 'stride' ? move.goal.at : move.type === 'settle' ? move.way.to.at : move.type === 'land' || move.type === 'kick' ? move.to.at : at)

/** The ground gives the height: on stairs a place that is a little further may be a whole step higher. */
const levelDistance = (one: Foothold, other: Foothold): number => Math.hypot(one.at.x - other.at.x, one.at.z - other.at.z)

const IN_NO_HURRY = { seconds: SETTLE.seconds, departure: 0 } as const
const settleStep = (foot: Foot, speed: Vec3, home: Foot, walk: Walk, dt: number, begin: { readonly seconds: number; readonly departure: number } = IN_NO_HURRY): Foot => {
  const move = foot.move.type === 'settle' ? foot.move : { type: 'settle', way: wayBetween(walk.footing, foot, home, home.yaw), yaw: foot.yaw, time: 0, ...begin } as const
  const time = move.time + dt
  // Where the foot belongs can change at once, when the body straightens up. Then it takes one more step.
  const way = redirected(walk.footing, move.way, nearerTo(home, move.way.to, NEW_GOAL.least * dt, home.yaw, walk), home.yaw)
  if (time >= move.seconds) return { ...home, ...way.to }
  const [t, room] = [time / move.seconds, lerp(1, SETTLE.low, walk.crouch ?? 0)]
  const swung = (share: number): Swung => swungAt(way, share, Math.sin(share * Math.PI) * SETTLE.lift * room, 0, foot.at, move.departure)
  return {
    ...notAbrupt(foot, broughtTo(walk.footing, foot.at, speed, swung(move.time / move.seconds), swung(t), foot.yaw, dt), Math.hypot(walk.motion.x, walk.motion.z), dt), yaw: move.yaw + turnBetween(move.yaw, home.yaw) * t,
    tilt: SETTLE.tilt * room * Math.sin(t * Math.PI) * (1 - t), move: { ...move, way, time },
  }
}
/** The goal of a step follows the place where the foot belongs now, but only this far. */
const nearerTo = (goal: Foothold, before: Foothold, most: number, yaw: number, walk: Walk): Foothold => {
  const left = levelDistance(goal, before)
  return left <= most ? goal : standingOn(lerp3(before.at, goal.at, most / left), yaw, walk)
}
/** Something can get in the way of a foot that is on its way already, or be gone from there. */
const notAbrupt = <T extends Foothold>({ at }: Foothold, now: T, speed: number, dt: number): T => {
  const [lift, swing] = [FASTEST.lift, FASTEST.swing].map((least) => (least + FASTEST.perSpeed * speed) * dt) as [number, number]
  const along = moveToward({ ...at, y: 0 }, { ...now.at, y: 0 }, swing)
  return { ...now, at: { ...along, y: clamp(now.at.y, at.y - lift, at.y + lift) } }
}
/** From wherever it is to the place where it stands, which takes a moment if that is further away. */
const putDown = (foot: Foot, to: Foothold, tilt: number, speed: number, dt: number): Foot => {
  const { at } = notAbrupt(foot, to, speed, dt)
  const missing = length(sub(at, to.at))
  const isThere = missing < 1e-6
  return { ...foot, ...to, at, tilt, lifted: isThere ? 0 : Math.min(foot.lifted, missing), move: isThere ? STAND : { type: 'land', to } }
}
/** A foot that has nothing to do comes down where it is: on its toes first after a jump, and the heel follows with the body. */
const resting = (foot: Foot, walk: Walk, dt: number): Foot => {
  const most = foot.lifted > 0 ? 0 : HEEL_RATE * dt
  return putDown(foot, foot.move.type === 'land' || foot.move.type === 'kick' ? foot.move.to : standingOn(foot.at, foot.yaw, walk), foot.tilt - clamp(foot.tilt, -most, most), 0, dt)
}

/** A foot that is put down right here, or stays where it is if nothing is known about the ground there: far up or down a slope. */
const standingOn = (at: Vec3, yaw: number, { footing }: Walk): Foothold =>
  footholdAt(footing, at, yaw) ?? { at: { ...at, y: footing(at.x, at.z) ?? at.y }, slope: 0 }
/** A step ends between two pictures: then the foot is where it was going, however many pictures there are. */
const landedAt = (foot: Foot, walk: Walk): Foothold =>
  (foot.move.type === 'stand' ? foot : foot.move.type === 'stride' ? foot.move.way.to : foot.move.type === 'land' || foot.move.type === 'kick' ? foot.move.to : standingOn(foot.at, foot.yaw, walk))
/** Over an edge the ground is suddenly another one. A foot that rolled over its sole would turn around its ankle at once, or the other way round. */
const liftedBy = (foot: Foot, at: Vec3, room: number, dt: number): number => {
  const most = Math.abs(at.y - foot.at.y) + FASTEST.lift * dt
  return clamp(room, foot.lifted - most, foot.lifted + most)
}
const leveled = ({ slope }: Foot, dt: number): number => lerp(slope, 0, ease(AIR.rate, dt))

const liftOf = (t: number, speed: number, running: number): number =>
  lerp(Math.sin(t * Math.PI) * (LIFT.least + LIFT.perSpeed * speed), Math.sin(t ** LIFT.early * Math.PI) ** 2 * LIFT.running, running)

/** Feet do not flip from one pitch or direction to another, whatever happens to the walk. */
const rolledFrom = (before: FootPose, now: Foot, dt: number): Foot => {
  const limited = (turn: number): number => clamp(turn, -FASTEST.roll * dt, FASTEST.roll * dt)
  return {
    ...now, tilt: before.tilt + limited(now.tilt - before.tilt), slope: before.slope + limited(now.slope - before.slope),
    yaw: before.yaw + limited(turnBetween(before.yaw, now.yaw)),
  }
}
