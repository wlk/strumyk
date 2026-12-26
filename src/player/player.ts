import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, ease, lerp, vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld, type RayHit } from '../physics/physicsWorld'
import { limitToCorridor } from '../world/stream'
import { terrainHeight } from '../world/terrain'
import { CLIMB, climbPosition, findTrunkTop, startClimb, type Climb } from './climb'

export interface MoveIntent {
  /** -1..1, forward is positive. */
  readonly forward: number
  /** -1..1, right is positive. */
  readonly right: number
  readonly run: boolean
  readonly jump: boolean
  /** View direction around +y; 0 looks toward -z. */
  readonly yaw: number
}
export const IDLE: MoveIntent = Object.freeze({ forward: 0, right: 0, run: false, jump: false, yaw: 0 })

const RADIUS = 0.27
const HALF = 0.6
const CENTER = RADIUS + HALF
export const EYE_HEIGHT = 1.64
const WALK = 2.1
const RUN = 4.3
const JUMP = 3.7
const GRAVITY = -14
const RESPONSE = 9
const MAX_SLOPE = (52 * Math.PI) / 180

/** Below this speed without a key pressed the player stands, m/s. */
const STANDING = 0.12
const FOOT = 0.15
const BODY = { radius: RADIUS, half: HALF } as const
/** Covering less than this share of the wanted way means that something is in the way. */
const BLOCKED = 0.35
/** On a trunk: slower, and drawn to its middle as long as the way leads along it. */
const BALANCE = { pace: 0.8, pull: 5, along: 0.6 } as const
const DOWN = vec3(0, -1, 0)
/** Steps change the height at once; the eyes follow. Metres per step that need no smoothing, and how fast the rest is caught up. */
const KNEES = { free: 0.06, rate: 9 } as const

export interface Surroundings {
  /** Water depth at the feet, metres. */
  readonly waterDepth: number
  /** 0..1 speed factor from what the hands are doing. */
  readonly load: number
}

export class Player {
  private readonly controller: RAPIER.KinematicCharacterController
  private readonly collider: RAPIER.Collider
  private velocity: Vec3 = vec3(0, 0, 0)
  private position: Vec3
  private previous: Vec3
  private grounded = true
  private limited = false
  /** Metres walked, drives steps and head movement. */
  private walked = 0
  /** How far the eyes are still behind the feet, now and one step ago. */
  private bend: readonly [now: number, before: number] = [0, 0]
  private climb: Climb | null = null
  private footing: RayHit | null = null

  constructor(private readonly world: PhysicsWorld, x: number, z: number, private readonly groundAt: (x: number, z: number) => number = terrainHeight) {
    this.position = vec3(x, groundAt(x, z) + CENTER + 0.06, z)
    this.previous = this.position
    this.controller = world.rapier.createCharacterController(0.02)
    this.controller.enableAutostep(0.38, 0.12, true)
    this.controller.enableSnapToGround(0.35)
    this.controller.setMaxSlopeClimbAngle(MAX_SLOPE)
    this.controller.setMinSlopeSlideAngle(MAX_SLOPE)
    this.controller.setApplyImpulsesToDynamicBodies(false)
    this.collider = world.rapier.createCollider(
      RAPIER.ColliderDesc.capsule(HALF, RADIUS).setTranslation(this.position.x, this.position.y, this.position.z)
        // Only queried by the controller: the capsule never pushes items around.
        .setCollisionGroups(FILTER.none),
    )
  }

  get feet(): Vec3 { return vec3(this.position.x, this.position.y - CENTER, this.position.z) }
  get atLimit(): boolean { return this.limited }
  get isGrounded(): boolean { return this.grounded }
  get standsOnWood(): boolean { return this.grounded && this.footing?.owner.type === 'wood' }
  get isClimbing(): boolean { return this.climb !== null }
  get distanceWalked(): number { return this.walked }
  /** Current movement, metres per second. */
  get motion(): Vec3 { return this.velocity }
  get speed(): number { return Math.hypot(this.velocity.x, this.velocity.z) }

  /** Eye position between the last two physics steps. */
  eye(alpha = 1): Vec3 {
    const { previous: a, position: b } = this
    return vec3(lerp(a.x, b.x, alpha), lerp(a.y - this.bend[1], b.y - this.bend[0], alpha) - CENTER + EYE_HEIGHT, lerp(a.z, b.z, alpha))
  }

  teleport(x: number, z: number): void {
    const spot = limitToCorridor(x, z)
    this.position = vec3(spot.x, this.groundAt(spot.x, spot.z) + CENTER + 0.06, spot.z)
    this.previous = this.position
    this.velocity = vec3(0, 0, 0)
    this.climb = this.footing = null
    this.bend = [0, 0]
    this.collider.setTranslation(this.position)
  }

  /** There is a trunk ahead that takes the jump key to get onto. */
  climbable(yaw: number): boolean {
    if (!this.grounded || this.climb) return false
    const top = findTrunkTop(this.world, this.feet, yaw, CLIMB.highest, BODY)
    return top !== null && top.y - this.feet.y > CLIMB.walking
  }

  private beginClimb(yaw: number, reach: number): boolean {
    const top = findTrunkTop(this.world, this.feet, yaw, reach, BODY)
    if (top) this.climb = startClimb(this.feet, top)
    return top !== null
  }

  private continueClimb(climb: Climb, dt: number): void {
    const next = { ...climb, time: climb.time + dt }
    const feet = climbPosition(next)
    const spot = limitToCorridor(feet.x, feet.z)
    this.previous = this.position
    this.bendKnees(0, dt)
    this.position = vec3(spot.x, feet.y + CENTER + 0.02, spot.z)
    this.collider.setTranslation(this.position)
    this.velocity = vec3(0, 0, 0)
    this.climb = next.time < next.seconds ? next : null
    this.grounded = this.climb === null
    this.footing = this.lookDown()
  }

  private bendKnees(rise: number, dt: number): void {
    const sudden = Math.sign(rise) * Math.max(0, Math.abs(rise) - KNEES.free)
    this.bend = [(this.bend[0] + sudden) * (1 - ease(KNEES.rate, dt)), this.bend[0]]
  }

  private lookDown(): RayHit | null {
    return this.world.castRay(vec3(this.position.x, this.position.y - HALF, this.position.z), DOWN, RADIUS + 0.2, FILTER.walk)
  }

  /** Walking along a trunk leads back to its middle; walking across it leads down. */
  private balance(wantX: number, wantZ: number): readonly [number, number] {
    const segment = this.standsOnWood ? this.footing?.segment : null
    if (!segment) return [wantX, wantZ]
    const { a, b } = segment
    const length = Math.hypot(b.x - a.x, b.z - a.z)
    if (length < 1e-3) return [wantX, wantZ]
    const [ux, uz] = [(b.x - a.x) / length, (b.z - a.z) / length]
    const [along, across] = [wantX * ux + wantZ * uz, wantZ * ux - wantX * uz]
    if (Math.abs(along) < Math.abs(across) * BALANCE.along) return [wantX, wantZ]
    const offset = (this.position.z - a.z) * ux - (this.position.x - a.x) * uz
    const back = -offset * BALANCE.pull
    return [ux * along * BALANCE.pace - uz * back, uz * along * BALANCE.pace + ux * back]
  }

  /** The controller lets the capsule creep downhill; feet on ordinary ground do not. */
  private standsFirm(intent: MoveIntent): boolean {
    if (intent.forward !== 0 || intent.right !== 0 || intent.jump || !this.grounded || this.speed > STANDING) return false
    if (this.standsOnWood) return true
    const { x, z } = this.position
    const rise = (dx: number, dz: number): number => (this.groundAt(x + dx, z + dz) - this.groundAt(x - dx, z - dz)) / (2 * FOOT)
    return Math.hypot(rise(FOOT, 0), rise(0, FOOT)) < Math.tan(MAX_SLOPE)
  }

  step(intent: MoveIntent, dt: number, around: Surroundings = { waterDepth: 0, load: 1 }): void {
    if (this.climb) return this.continueClimb(this.climb, dt)
    const size = Math.max(1, Math.hypot(intent.forward, intent.right))
    const wading = lerp(1, 0.45, clamp((around.waterDepth - 0.05) / 0.4, 0, 1))
    const top = (intent.run ? RUN : WALK) * wading * around.load
    const [sin, cos] = [Math.sin(intent.yaw), Math.cos(intent.yaw)]
    const [wantX, wantZ] = this.balance(
      ((-sin * intent.forward + cos * intent.right) / size) * top, ((-cos * intent.forward - sin * intent.right) / size) * top,
    )
    const k = ease(this.grounded ? RESPONSE : RESPONSE * 0.25, dt)
    if (intent.jump && this.grounded && this.beginClimb(intent.yaw, CLIMB.highest)) return
    const jumping = intent.jump && this.grounded
    const vy = jumping ? JUMP : this.grounded ? -0.6 : this.velocity.y + GRAVITY * dt
    this.velocity = vec3(lerp(this.velocity.x, wantX, k), vy, lerp(this.velocity.z, wantZ, k))

    if (jumping) this.controller.disableSnapToGround()
    this.controller.computeColliderMovement(
      this.collider, { x: this.velocity.x * dt, y: vy * dt, z: this.velocity.z * dt }, undefined, FILTER.walk,
    )
    if (jumping) this.controller.enableSnapToGround(0.35)
    const move = this.controller.computedMovement()
    this.grounded = this.controller.computedGrounded() && !jumping

    const firm = this.grounded && this.standsFirm(intent)
    if (firm) this.velocity = vec3(0, this.velocity.y, 0)
    const next = limitToCorridor(this.position.x + (firm ? 0 : move.x), this.position.z + (firm ? 0 : move.z))
    this.limited = next.limited
    this.previous = this.position
    // Never below the ground, whatever the solver says.
    const y = Math.max(this.position.y + move.y, this.groundAt(next.x, next.z) + CENTER - 0.12)
    this.bendKnees(this.grounded && !jumping ? y - this.position.y : 0, dt)
    this.position = vec3(next.x, y, next.z)
    this.collider.setTranslation(this.position)
    const travelled = Math.hypot(this.position.x - this.previous.x, this.position.z - this.previous.z)
    // Walls stop the speed as well, so steps do not play while pushing against a tree.
    if (travelled < this.speed * dt * 0.3) this.velocity = vec3(this.velocity.x * 0.6, this.velocity.y, this.velocity.z * 0.6)
    if (this.grounded) this.walked += travelled
    this.footing = this.lookDown()
    // A trunk in the way is climbed by walking on.
    const wanted = Math.hypot(wantX, wantZ)
    if (this.grounded && wanted > STANDING && travelled < wanted * dt * BLOCKED) this.beginClimb(Math.atan2(-wantX, -wantZ), CLIMB.walking)
  }
}
