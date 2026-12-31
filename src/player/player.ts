import RAPIER from '@dimforge/rapier3d-compat'
import { add, clamp, distance, dot, ease, length, lerp, lerp3, level, levelDistance, pulled, scale, smoothstep, steepness, sub, vec3, type Moving, type Vec3 } from '../core/math'
import { FILTER, STEP, type Owner, type PhysicsWorld, type RayHit } from '../physics/physicsWorld'
import { isOnFallenTree } from '../world/ruins'
import { isIndoors } from '../world/site'
import { isOnCliff } from '../world/canyon'
import { limitToRange, type RangePoint } from '../world/land/range'
import { terrainHeight } from '../world/terrain'
import { edgeInTower, type Edge } from './brink'
import { CLIMB, findTrunkTop, roomFor, STUCK, type Body } from './climb'
import { HALF_STEP, levelledOut, UNBENT, type Flight, type Way } from './knees'
import type { Against, Resistance } from './legs'
import { leanDuring, placeDuring, startClimb, type Climb } from './ontoTrunk'
import { rimAround } from './rim'
import { beginSitting, bootsDuring, goOnSitting, headDuring, rising, type Seat, type Seated, type Sit } from './sitting'
import { runningAt } from './sway'
import { wadingPace, wadingStart } from './wading'

export interface MoveIntent {
  /** -1..1, forward is positive. */
  readonly forward: number
  /** -1..1, right is positive. */
  readonly right: number
  readonly run: boolean
  /** Wins over running. */
  readonly slow: boolean
  readonly crouch: boolean
  readonly jump: boolean
  /** View direction around +y; 0 looks toward -z. */
  readonly yaw: number
}
export const IDLE: MoveIntent = Object.freeze({ forward: 0, right: 0, run: false, slow: false, crouch: false, jump: false, yaw: 0 })

/** How the player moves; decides how loud and how long the steps are. */
export type Pace = 'quiet' | 'walk' | 'run'

const RADIUS = 0.27
const UPRIGHT: Body = { radius: RADIUS, half: 0.6 }
const CROUCHED: Body = { radius: RADIUS, half: 0.2 }
/** Height of the eyes above the feet, metres, and how fast they move between the two: like on a spring. */
const EYES = { upright: 1.64, crouched: 0.86, rate: 15 } as const
/** Water deeper than this is no place to crouch, metres. */
const DUCKING_DEPTH = 0.5
/** Metres per second. */
export const SPEED: Readonly<Record<Pace, number>> = { quiet: 1.05, walk: 2.1, run: 4.3 }
const JUMP = 3.7
const GRAVITY = -14
/** Somebody who jumps and covers less than this share of the way up has hit something. */
const BUMPED = 0.9
/** The speed follows the wish of the player, per second. */
export const RESPONSE = 9
/**
 * Keeps the feet on the ground, m/s. In the forest it also makes steep banks hard to climb. Whoever wades is slower and pressed down less by
 * as much. Where the ground rises so is everybody who is slower than somebody who walks: sneaking, crouching, with a load, stopped by
 * something, and in the moment of setting off. They would slide back as fast as they get on, and stand there for ever. That begins at a slope
 * of `from`, counts in full at `to`, and ends between `hard` and `steep`, 40 and 45 degrees: such banks still hold everybody back who does not
 * jump or run. On the stairs of the tower more than the least would stop them.
 */
const PRESS = { forest: -0.6, least: -0.1, from: 0.15, to: 0.4, hard: 0.84, steep: 1 } as const
const MAX_SLOPE = (52 * Math.PI) / 180
/** So far the feet may get below the ground, metres: its collider has corners. */
const SINKS = 0.12

/**
 * Walls, trunks and the edge of the forest stop the body or turn it aside at once, and along a wall the controller now and then stands still
 * for a single step. If the body misses more than this share of what the player wants, the legs follow it within a moment, per second.
 */
const TURNED_ASIDE = { share: 0.25, rate: 20 } as const
/** Below this speed without a key pressed the player stands, m/s. */
const STANDING = 0.12
/** Whoever sits stands up for any step that is wanted more than this, 0..1: a stick is never quite in the middle. */
const WANTS_AWAY = 0.15
/**
 * Somebody whom no look at the ground has moved by more than this, metres, for so many steps, looks only at every sixth from then on: each
 * goes through all triangles around the body. Digging, or a stone that is taken away, is still noticed within a tenth of a second.
 */
const RESTS = { within: 0.0005, after: 60, every: 6 } as const
const FOOT = 0.15
/** Covering less than this share of the wanted way means that something is in the way. */
const BLOCKED = 0.35
/**
 * Whoever covers less than the first share of the wanted way is stopped by something, and nothing is in the way from the second one on. This is
 * the mean over a while, with a rate per second, because in front of a ledge the controller shakes the body to and fro.
 */
const STOPPED = { from: 0.15, to: 0.45, rate: 6 } as const
/** On a trunk: slower, and drawn to its middle as long as the way leads along it. */
const BALANCE = { pace: 0.8, pull: 5, along: 0.6 } as const
const DOWN = vec3(0, -1, 0)
/** The capsule settles on a slope this fast, per second. */
const SETTLING = 9
/** What is further up or down than this is no step any more, metres. */
const STEP_HEIGHT = 0.45
/** The capsule rests on a slope with the side of its round end: the ground below its middle is lower, but the steepest slope counts like this one. */
const STEEPEST = 0.6
/** The controller keeps the capsule this far away from everything, metres. */
const SKIN = 0.02
/** Ground this far below the feet still holds them: the body goes down a slope and does not hop, metres. */
const SNAP = 0.35
/** Feet that are no deeper below the ice than this step up onto it, metres. From deeper water nobody gets up: there the legs push the ice apart. */
export const ONTO_ICE = 0.3
/** The legs of a walker are never both straight, and a runner lands on bent knees: the eyes are lower by this, metres, from this speed on, m/s. */
const STEPPING = { walking: 0.04, from: 1.5, running: 0.03 } as const
/** Height of the eyes of somebody who does not crouch, metres above the feet, by the speed in m/s. */
export const eyesOnTheMove = (speed: number): number => EYES.upright - STEPPING.walking * clamp(speed / STEPPING.from, 0, 1) - STEPPING.running * runningAt(speed)
/** Only somebody who ducks has the eyes lower than this. */
const RUNNERS_EYES = EYES.upright - STEPPING.walking - STEPPING.running
const UPRIGHT_EYES: Moving = { at: EYES.upright, speed: 0 }
const STRAIGHT = vec3(0, 0, 0)

export interface Surroundings {
  /** Water depth at the feet, metres, and how soft the ground is below it: 0 for gravel, 1 for mud. */
  readonly waterDepth: number
  readonly soft?: number
  /** 0..1 speed factor from what the hands are doing. */
  readonly load: number
  /** No faster than this, m/s: somebody who stands on one leg. */
  readonly most?: number
  /** The feet are led by what the hands do: then nobody climbs onto what is in the way. */
  readonly isLed?: boolean
  /** How far down the back has brought the head already, for something that the hands do: metres. */
  readonly bent?: number
  /** What lies firm at the legs and stops them, and what they will never move: that is stepped onto. */
  readonly legs?: Pick<Resistance, 'against' | 'firm'>
}

/**
 * The height of ice that carries a walker at a place, or null where there is none or it would not hold.
 * `onIt`: for somebody who stands on it already, and stays there on less than it takes to step onto it.
 */
export type Carrying = (x: number, z: number, onIt: boolean) => number | null
const NO_ICE: Carrying = () => null

/** What lies firm at the legs takes its share of a step toward it away. Along its side the body goes on. */
const heldBack = (way: Vec3, against: readonly Against[]): Vec3 => against.reduce((left, { toward, share }) => {
  const into = Math.max(0, dot(left, toward)) * share
  return vec3(left.x - toward.x * into, left.y, left.z - toward.z * into)
}, way)

/** Level movement of the body in one step, m/s. Freely: that is about where the player wanted to go. */
interface Movement { readonly by: Vec3; readonly freely: boolean }
const NOT_MOVED: Movement = { by: STRAIGHT, freely: true }

export class Player {
  private readonly controller: RAPIER.KinematicCharacterController
  private readonly collider: RAPIER.Collider
  /** Where the player wants to go, m/s, where the body went in the last step, and what the legs make of that. */
  private velocity: Vec3 = STRAIGHT
  private wanted: Vec3 = STRAIGHT
  private moved: Movement = NOT_MOVED
  private going: Vec3 = STRAIGHT
  /** Which share of the wanted way it has covered lately. */
  private progress = 1
  private position: Vec3
  private previous: Vec3
  private grounded = true
  /** For how many steps the player has stood on one spot. */
  private stood = 0
  /** What the water leaves of the speed, 0..1. In the air: what it left at the jump. */
  private wading = 1
  private limited = false
  /** Metres walked, drives steps and head movement. */
  private walked = 0
  /** How far the capsule is above the ground on a slope, metres, now and one step ago: legs reach down to the ground. */
  private hover: readonly [now: number, before: number] = [0, 0]
  /** How far the knees are bent more than usual, now and one step ago. */
  private knees = UNBENT
  private bendBefore = 0
  private body: Body = UPRIGHT
  /** Height of the eyes above the feet, now and one step ago. */
  private eyes: Moving = UPRIGHT_EYES
  private eyesBefore: number = EYES.upright
  private lastPace: Pace = 'walk'
  private climb: Climb | null = null
  /** On a seat, or on the way there or back, and what `hover` was before. */
  private sit: Sit | null = null
  private hovered = 0
  /** For how long something has been in the way of somebody who walks on, seconds. */
  private blocked = 0
  /** How far the head goes ahead and down over a trunk, now and one step ago. */
  private lean: readonly [now: Vec3, before: Vec3] = [STRAIGHT, STRAIGHT]
  private footing: RayHit | null = null
  /** The feet are on ice, which no collider knows: the water below it is not solid. */
  private onIce = false
  /** Whoever sits now stood on ice before. */
  private leftIce = false
  /** Where the feet last stood firmly. */
  private hold: Vec3

  /** A walk begins on the ground. `iceAt` is asked from the first step on: the ice may be made later than the walker. */
  constructor(
    private readonly world: PhysicsWorld, x: number, z: number, private readonly groundAt: (x: number, z: number) => number = terrainHeight,
    private readonly iceAt: Carrying = NO_ICE,
  ) {
    this.position = vec3(x, groundAt(x, z) + this.center + 0.06, z)
    this.previous = this.position
    this.hold = this.feet
    this.controller = world.rapier.createCharacterController(SKIN)
    this.controller.enableAutostep(0.38, 0.12, true)
    this.controller.enableSnapToGround(SNAP)
    this.controller.setMaxSlopeClimbAngle(MAX_SLOPE)
    this.controller.setMinSlopeSlideAngle(MAX_SLOPE)
    this.controller.setApplyImpulsesToDynamicBodies(false)
    this.collider = world.rapier.createCollider(
      RAPIER.ColliderDesc.capsule(this.body.half, RADIUS).setTranslation(this.position.x, this.position.y, this.position.z)
        // Only queried by the controller: the capsule never pushes items around.
        .setCollisionGroups(FILTER.none),
    )
  }

  /** Height of the middle of the body above the feet. */
  private get center(): number { return RADIUS + this.body.half }
  get feet(): Vec3 { return vec3(this.position.x, this.position.y - this.center, this.position.z) }
  /** Where to go on after a break: not in the middle of a jump or halfway up a trunk. */
  get foothold(): Vec3 { return this.hold }
  get atLimit(): boolean { return this.limited }
  get isGrounded(): boolean { return this.grounded }
  /** What is under the feet, or null in the air. */
  get standsOn(): Owner['type'] | null { return this.grounded ? this.footing?.owner.type ?? null : null }
  get standsOnWood(): boolean { return this.grounded && this.footing?.owner.type === 'wood' }
  get standsOnIce(): boolean { return this.grounded && this.onIce }
  get isClimbing(): boolean { return this.climb !== null }
  /** The climb that is going on, between the last two physics steps. */
  climbAt(alpha = 1): Climb | null { return this.climb && { ...this.climb, time: Math.max(0, this.climb.time - (1 - alpha) * STEP) } }
  /** On a seat, or on the way there or back. */
  get isSitting(): boolean { return this.sit !== null }
  get isRising(): boolean { return this.sit?.rises ?? false }
  /** How they sit, between the last two physics steps. */
  seatAt(alpha = 1): Seated | null {
    return this.sit && { yaw: this.sit.seat.yaw, hangs: this.sit.seat.hangs, share: clamp(lerp(this.sit.before, this.sit.share.at, alpha), 0, 1) }
  }
  get isCrouching(): boolean { return this.body === CROUCHED }
  /** 0..1: how far the player has gone down to crouch, between the last two physics steps. */
  crouchAt(alpha = 1): number { return clamp((RUNNERS_EYES - lerp(this.eyesBefore, this.eyes.at, alpha)) / (RUNNERS_EYES - EYES.crouched), 0, 1) }
  get pace(): Pace { return this.lastPace }
  get distanceWalked(): number { return this.walked }
  /** Current movement, metres per second: where the body really goes. */
  get motion(): Vec3 { return vec3(this.going.x, this.velocity.y, this.going.z) }
  get speed(): number { return length(this.going) }
  /** Where the legs push, metres per second: also against something that stops the body. */
  get push(): Vec3 { return level(this.velocity) }
  /** Where the player wants to go right now, metres per second. */
  get wish(): Vec3 { return this.wanted }
  private get wantedSpeed(): number { return length(this.push) }

  /** Point on the ground between the feet, between the last two physics steps. */
  feetAt(alpha: number): Vec3 {
    const { x, y, z } = lerp3(this.previous, this.position, alpha)
    return vec3(x, y - this.center - lerp(this.hover[1], this.hover[0], alpha), z)
  }

  /** Eye position between the last two physics steps, with the head held level. */
  eye(alpha = 1): Vec3 {
    const above = lerp(this.eyesBefore - this.bendBefore, this.eyes.at - this.knees.bend.at, alpha)
    return add(this.feetAt(alpha), add(vec3(0, above, 0), lerp3(this.lean[1], this.lean[0], alpha)))
  }

  teleport(x: number, z: number): void {
    this.put(vec3(x, -Infinity, z), UPRIGHT)
  }

  /** Go on at a foothold of an earlier walk: on the ground, a trunk or a floor of the tower. */
  resume(foothold: Vec3, crouching: boolean): void { this.put(foothold, crouching ? CROUCHED : UPRIGHT) }

  /** The feet come down on the ground, on ice that carries or, if that is higher, at the given height. */
  private put({ x, y, z }: Vec3, body: Body): void {
    const spot = limitToRange(x, z)
    this.changeBody(body)
    this.eyesBefore = this.isCrouching ? EYES.crouched : EYES.upright
    this.eyes = { at: this.eyesBefore, speed: 0 }
    this.onIce = false
    this.position = vec3(spot.x, Math.max(y, this.groundAt(spot.x, spot.z), this.iceAt(spot.x, spot.z, false) ?? -Infinity) + this.center + 0.06, spot.z)
    this.previous = this.position
    this.hold = this.feet
    this.stop()
    this.climb = this.sit = this.footing = null
    this.blocked = 0
    this.stood = 0
    this.lean = [STRAIGHT, STRAIGHT]
    this.hover = [0, 0]
    this.knees = UNBENT
    this.bendBefore = 0
    this.collider.setTranslation(this.position)
  }

  /** The feet stay where they are. */
  private changeBody(body: Body): void {
    const lift = body.half - this.body.half
    const raised = ({ x, y, z }: Vec3): Vec3 => vec3(x, y + lift, z)
    this.body = body
    this.stood = 0
    this.position = raised(this.position)
    this.previous = raised(this.previous)
    this.collider.setHalfHeight(body.half)
    this.collider.setTranslation(this.position)
  }

  /**
   * Crouch, or stand up as soon as there is room above. Nobody goes down twice: the knees of somebody who is `bent` down already bend only
   * as the back straightens. The head would end up in the grass.
   */
  private crouch(wanted: boolean, bent: number, dt: number): void {
    if (wanted && !this.isCrouching) this.changeBody(CROUCHED)
    else if (!wanted && this.isCrouching && roomFor(this.world, UPRIGHT)(this.feet)) this.changeBody(UPRIGHT)
    this.moveEyes(this.isCrouching ? Math.max(EYES.crouched, Math.min(this.eyes.at, EYES.crouched + bent)) : eyesOnTheMove(this.speed), dt)
  }
  private moveEyes(height: number, dt: number): void {
    this.eyesBefore = this.eyes.at
    this.eyes = pulled(this.eyes, height, EYES.rate, dt)
  }

  /** There is a trunk ahead that takes the jump key to get onto. */
  climbable(yaw: number): boolean {
    if (!this.grounded || this.climb || this.isCrouching) return false
    const top = findTrunkTop(this.world, this.feet, yaw, CLIMB.highest, UPRIGHT)
    return top !== null && top.point.y - this.feet.y > CLIMB.walking
  }

  /** `way` is the direction of the trunk, `yaw` that of the view. */
  private beginClimb(way: number, yaw: number, reach: number, firm?: ReadonlySet<number>): boolean {
    if (this.isCrouching) return false
    const top = findTrunkTop(this.world, this.feet, way, reach, UPRIGHT, { isStuck: this.blocked > STUCK.seconds, firm })
    if (!top) return false
    this.climb = startClimb({ from: this.feet, to: top.point, yaw, wood: top.segment })
    this.blocked = 0
    return true
  }

  private continueClimb(climb: Climb, dt: number): void {
    this.onIce = false
    const next = { ...climb, time: climb.time + dt }
    const feet = placeDuring(next)
    const spot = limitToRange(feet.x, feet.z)
    this.previous = this.position
    this.bendKnees({ falls: 0, together: true }, dt)
    this.moveEyes(EYES.upright, dt)
    this.position = vec3(spot.x, feet.y + this.center + SKIN, spot.z)
    this.collider.setTranslation(this.position)
    this.stop()
    this.lean = [leanDuring(next).by, this.lean[0]]
    this.climb = next.time < next.seconds ? next : null
    this.grounded = this.climb === null
    this.lookDown(dt)
  }

  /** `turn`: how far the seat makes them turn around, radians. Nobody sits down in the middle of something else. */
  sitDown(seat: Seat, turn: number): boolean {
    if (!this.grounded || this.climb || this.sit || this.isCrouching) return false
    this.sit = beginSitting(seat, turn)
    this.leftIce = this.onIce
    this.hovered = this.hover[0]
    return true
  }
  /** Softly, back to where they stood before. */
  standUp(): void { this.sit = this.sit && rising(this.sit) }

  /** Neither sitting down nor standing up asks what is in the way: the place was looked at before, and they return to where they came from. */
  private continueSitting(before: Sit, { forward, right, jump, crouch }: MoveIntent, dt: number): void {
    const sit = goOnSitting(jump || crouch || Math.hypot(forward, right) > WANTS_AWAY ? rising(before) : before, dt)
    const share = sit?.share.at ?? 0
    const boots = bootsDuring(before.seat, share)
    // The seat carries them, and not the ice in front of it. Back on it they are no newcomers: thin ice holds only those who are on it already.
    this.onIce = sit === null && this.leftIce
    this.previous = this.position
    this.bendKnees({ falls: 0, together: true }, dt)
    this.moveEyes(EYES.upright, dt)
    this.position = vec3(boots.x, boots.y + this.center, boots.z)
    this.collider.setTranslation(this.position)
    this.stop()
    this.lean = [headDuring(before.seat, share), this.lean[0]]
    this.hover = [this.hovered * (1 - share), this.hover[0]]
    this.sit = sit
  }

  /** How high something is that carries a foot, seen from the feet of the player, metres. */
  private stepAt(x: number, z: number): number {
    const { y } = this.feetAt(1)
    const hit = this.world.castRay(vec3(x, y + STEP_HEIGHT, z), DOWN, 2 * STEP_HEIGHT, FILTER.walk)
    const ice = this.onIce ? this.iceAt(x, z, true) : null
    // Rays can slip through between two triangles of the ground. One that begins inside a wall ends at once, which is too high for a step.
    const height = Math.max(this.groundAt(x, z) - y, hit ? STEP_HEIGHT - hit.distance : -Infinity, ice === null ? -Infinity : ice - y)
    return Math.abs(height) < STEP_HEIGHT ? height : 0
  }

  /** The ground half a step ahead and behind. Whoever stands, or is stopped by something, has both feet below the body. */
  private feelWay(): Way {
    const { speed, going, position: { x, z } } = this
    const walks = smoothstep(STOPPED.from, STOPPED.to, this.progress)
    if (speed < STANDING || walks <= 0) return { ahead: 0, behind: 0, speed }
    const [dx, dz] = [(going.x / speed) * HALF_STEP, (going.z / speed) * HALF_STEP]
    return { ahead: walks * this.stepAt(x + dx, z + dz), behind: walks * this.stepAt(x - dx, z - dz), speed }
  }

  private bendKnees(now: Way | Flight, dt: number): void {
    this.bendBefore = this.knees.bend.at
    this.knees = levelledOut(this.knees, this.feetAt(1).y - this.feetAt(0).y, now, dt)
  }

  /** What is below the middle of the body, and how far below: on a round trunk not as far as on a slope of the same steepness. */
  private lookDown(dt: number): void {
    // Under ice that carries there is nothing the feet have to reach down to.
    this.footing = this.onIce ? null : this.world.castRay(vec3(this.position.x, this.position.y - this.body.half, this.position.z), DOWN, RADIUS + 0.2, FILTER.walk)
    const gap = this.grounded && this.footing ? clamp(this.footing.distance - RADIUS - SKIN, 0, RADIUS / Math.max(STEEPEST, this.footing.normal.y) - RADIUS) : 0
    this.hover = [lerp(this.hover[0], gap, ease(SETTLING, dt)), this.hover[0]]
  }

  /** Walking along a trunk leads back to its middle; walking across it leads down. */
  private balance(wantX: number, wantZ: number): readonly [number, number] {
    const segment = this.standsOnWood ? this.footing?.segment : null
    if (!segment) return [wantX, wantZ]
    const { a, b } = segment
    const length = levelDistance(b, a)
    if (length < 1e-3) return [wantX, wantZ]
    const [ux, uz] = [(b.x - a.x) / length, (b.z - a.z) / length]
    const [along, across] = [wantX * ux + wantZ * uz, wantZ * ux - wantX * uz]
    if (Math.abs(along) < Math.abs(across) * BALANCE.along) return [wantX, wantZ]
    const offset = (this.position.z - a.z) * ux - (this.position.x - a.x) * uz
    const back = -offset * BALANCE.pull
    return [ux * along * BALANCE.pace - uz * back, uz * along * BALANCE.pace + ux * back]
  }

  /** How fast the body of somebody who wants to walk like this is pressed to the ground, m/s. `speed`: how fast they are by now, m/s. */
  private press(wantX: number, wantZ: number, speed: number): number {
    const { x, z } = this.position
    if (isIndoors(x, z)) return PRESS.least
    const wanted = Math.hypot(wantX, wantZ)
    if (wanted < STANDING || speed >= SPEED.walk || this.standsOnWood) return Math.min(PRESS.least, PRESS.forest * this.wading)
    const [dx, dz] = [(wantX / wanted) * FOOT, (wantZ / wanted) * FOOT]
    const rise = (this.groundAt(x + dx, z + dz) - this.groundAt(x - dx, z - dz)) / (2 * FOOT)
    const relief = smoothstep(PRESS.from, PRESS.to, rise) * (1 - smoothstep(PRESS.hard, PRESS.steep, rise))
    return Math.min(PRESS.least, PRESS.forest * Math.min(this.wading, lerp(1, speed / SPEED.walk, relief)))
  }

  /** The controller lets the capsule creep downhill; feet on ordinary ground do not. */
  private standsFirm(intent: MoveIntent): boolean {
    if (intent.forward !== 0 || intent.right !== 0 || intent.jump || !this.grounded || this.wantedSpeed > STANDING) return false
    if (this.standsOnWood) return true
    const { x, z } = this.position
    return steepness(this.groundAt, x, z, FOOT) < Math.tan(MAX_SLOPE)
  }

  /**
   * The height of the ice that carries the body at a place, if its feet come down on it there: from above, from beside it,
   * or out of water that is shallow enough to step up from. `y` is where the middle of the body would be without it.
   */
  private iceUnder(x: number, z: number, y: number): number | null {
    // Whoever jumps up out of a hole is not caught by the ice on the way up.
    if (this.velocity.y > 0) return null
    const top = this.iceAt(x, z, this.onIce)
    if (top === null) return null
    const [before, after] = [this.position.y - this.center, y - this.center]
    // Feet on the bed step up, and feet on ice where it lies higher. Whoever is in the air has to come from above: a jump in a deep hole ends in the hole.
    const below = this.grounded || this.onIce ? ONTO_ICE : SKIN
    return before >= top - below && after <= top + SKIN ? top : null
  }

  private stop(): void {
    this.velocity = this.wanted = this.going = STRAIGHT
    this.moved = NOT_MOVED
    this.progress = 1
  }

  /** The legs go along with the body, and not with the keys: at once if both agree, or else within a moment. */
  private takeAlong(dt: number): void {
    const [before, { x, z }] = [this.moved, sub(this.position, this.previous)]
    const by = vec3(x / dt, 0, z / dt)
    const freely = distance(by, this.push) <= TURNED_ASIDE.share * this.wantedSpeed
    const from = freely && before.freely ? add(this.going, sub(by, before.by)) : this.going
    this.going = lerp3(from, by, ease(TURNED_ASIDE.rate, dt))
    this.moved = { by, freely }
    this.progress = lerp(this.progress, this.wantedSpeed > STANDING ? dot(by, this.push) / this.wantedSpeed ** 2 : 1, ease(STOPPED.rate, dt))
  }

  /** How far the body gets when it wants to go this way: walls, trunks and slopes are in it. */
  private wayPast(wanted: Vec3, jumping: boolean): Vec3 {
    if (jumping) this.controller.disableSnapToGround()
    this.controller.computeColliderMovement(this.collider, wanted, undefined, FILTER.body)
    if (jumping) this.controller.enableSnapToGround(SNAP)
    const { x, y, z } = this.controller.computedMovement()
    return vec3(x, y, z)
  }

  /** Where a movement leads. The collider of the ground is only nearly as steep as a wall of rock: what the body sinks into that must not lift it up. */
  private placeAfter({ x, z }: Vec3): RangePoint {
    const next = limitToRange(this.position.x + x, this.position.z + z)
    const rise = this.groundAt(next.x, next.z) + this.center - SINKS - this.position.y
    const isLifted = rise > Math.hypot(x, z) * Math.tan(MAX_SLOPE) && isOnCliff(next.x, next.z, 0)
    return isLifted ? { x: this.position.x, z: this.position.z, limited: false } : next
  }

  /** The edge of the tower or of the canyon beside the body. The fallen tree is the other way out of the tower: whoever balances there may fall. */
  private edgeBeside(isGrounded: boolean): Edge | null {
    const { feet } = this
    const onFallenTree = this.footing?.owner.type === 'wood' && isOnFallenTree(feet.x, feet.z)
    return onFallenTree ? null : edgeInTower(this.world, feet, this.hold) ?? rimAround(feet, isGrounded)
  }

  /** The same, but never over such an edge: the body goes on along it, or else only up and down. */
  private wayFor(wanted: Vec3, jumping: boolean): Vec3 {
    const way = this.wayPast(wanted, jumping)
    const edge = this.edgeBeside(this.grounded && !jumping)
    if (!edge?.isCrossedBy(way.x, way.z)) return way
    for (const [x, z] of edge.along(wanted.x, wanted.z)) {
      const along = this.wayPast(vec3(x, wanted.y, z), jumping)
      if (!edge.isCrossedBy(along.x, along.z)) return along
    }
    const { x, y, z } = this.wayPast(vec3(0, wanted.y, 0), jumping)
    // On a slope the controller lets the body slide even then.
    return edge.isCrossedBy(x, z) ? vec3(0, y, 0) : vec3(x, y, z)
  }

  /** Where somebody wants to go who holds these keys here, metres per second. */
  private wishOf(intent: MoveIntent, around: Surroundings): Vec3 {
    this.lastPace = intent.slow || this.isCrouching ? 'quiet' : intent.run ? 'run' : 'walk'
    // In the air nobody gets faster than they left the water, or they would hop through every pond.
    this.wading = Math.min(wadingPace(around.waterDepth, around.soft ?? 0), this.grounded ? 1 : this.wading)
    const top = Math.min(around.most ?? Infinity, SPEED[this.pace] * this.wading * around.load)
    const { forward, right, yaw } = intent
    const [size, sin, cos] = [Math.max(1, Math.hypot(forward, right)), Math.sin(yaw), Math.cos(yaw)]
    const [x, z] = this.balance(((-sin * forward + cos * right) / size) * top, ((-cos * forward - sin * right) / size) * top)
    return vec3(x, 0, z)
  }

  /** The speed follows what the legs want, in the air only a little. */
  private speedUp(jumping: boolean, dt: number): void {
    const { velocity, wanted } = this
    const k = ease(this.grounded ? RESPONSE * wadingStart(this.wading) : RESPONSE * 0.25, dt)
    const [x, z] = [lerp(velocity.x, wanted.x, k), lerp(velocity.z, wanted.z, k)]
    const y = jumping ? JUMP : this.grounded ? this.press(wanted.x, wanted.z, Math.hypot(x, z)) : velocity.y + GRAVITY * dt
    this.velocity = vec3(x, y, z)
  }

  /** Moves the body at its speed, as far as it gets. Returns how far up it went, and how far along the ground, metres. */
  private go(intent: MoveIntent, jumping: boolean, against: readonly Against[], dt: number): { readonly up: number; readonly along: number } {
    const rests = this.stood > RESTS.after && this.stood % RESTS.every !== 0 && this.standsFirm(intent)
    const ahead = scale(this.velocity, dt)
    // Whoever jumps gets over what lies at the legs.
    const move = rests ? STRAIGHT : this.wayFor(this.grounded && !jumping ? heldBack(ahead, against) : ahead, jumping)
    if (!rests) this.grounded = this.controller.computedGrounded() && !jumping
    const firm = rests || this.standsFirm(intent)
    this.stood = firm && Math.abs(move.y) < RESTS.within ? this.stood + 1 : 0
    if (firm) this.velocity = vec3(0, this.velocity.y, 0)
    const next = this.placeAfter(firm ? STRAIGHT : move)
    this.limited = next.limited
    // Never below the ground, whatever the solver says.
    const sunk = Math.max(this.position.y + move.y, this.groundAt(next.x, next.z) + this.center - SINKS)
    const ice = jumping ? null : this.iceUnder(next.x, next.z, sunk)
    this.onIce = ice !== null
    if (this.onIce) this.grounded = true
    this.previous = this.position
    this.position = vec3(next.x, ice === null ? sunk : ice + this.center + SKIN, next.z)
    this.collider.setTranslation(this.position)
    return { up: move.y, along: levelDistance(this.position, this.previous) }
  }

  step(intent: MoveIntent, dt: number, around: Surroundings = { waterDepth: 0, load: 1 }): void {
    if (this.climb) return this.continueClimb(this.climb, dt)
    if (this.sit) return this.continueSitting(this.sit, intent, dt)
    this.lean = [STRAIGHT, this.lean[0]]
    // Nobody ducks where the head would end up under water.
    this.crouch(intent.crouch && around.waterDepth < DUCKING_DEPTH, around.bent ?? 0, dt)
    this.wanted = this.wishOf(intent, around)
    if (intent.jump && this.grounded && this.beginClimb(intent.yaw, intent.yaw, CLIMB.highest)) return
    const jumping = intent.jump && this.grounded && !this.isCrouching
    this.speedUp(jumping, dt)
    const { up, along } = this.go(intent, jumping, around.legs?.against ?? [], dt)
    // Walls stop the speed as well, so steps do not play while pushing against a tree.
    if (along < this.wantedSpeed * dt * 0.3) this.velocity = vec3(this.velocity.x * 0.6, this.velocity.y, this.velocity.z * 0.6)
    this.takeAlong(dt)
    if (this.grounded) this.walked += along
    this.lookDown(dt)
    // Whoever rises more slowly than the jump has hit something with the head.
    const bumps = this.velocity.y > 0 && up < this.velocity.y * dt * BUMPED
    this.bendKnees(this.grounded ? this.feelWay() : { falls: GRAVITY * dt, together: jumping || bumps }, dt)
    if (this.grounded) this.hold = this.feet
    // A trunk in the way is climbed by walking on.
    const { x, z } = this.wanted
    const wanted = Math.hypot(x, z)
    this.blocked = this.grounded && wanted > STANDING && along < wanted * dt * BLOCKED ? this.blocked + dt : 0
    if (this.blocked > 0 && !around.isLed) this.beginClimb(Math.atan2(-x, -z), intent.yaw, CLIMB.walking, around.legs?.firm)
  }
}
