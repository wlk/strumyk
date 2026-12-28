import { add, clamp, dot, ease, length, lerp, quatInverse, rotate, scale, smoothstep, sub, vec3, type Vec3 } from '../core/math'
import { STEP, type Item } from '../physics/physicsWorld'
import { awayFrom } from '../player/bootOnRock'
import { aheadOf } from '../player/head'
import type { Player } from '../player/player'
import { canMove, letGoOf, pushOn, STRENGTH } from '../player/pushForce'
import { heaving, isOutOfReach, strained, type Effort, type Pushable } from '../player/shoving'
import type { Footwork } from './footwork'

/**
 * How far the sole on the rock is ahead of the feet, metres: the walker wants to stand `close` behind it, sets the boot on it from as far as
 * `sets`, pushes less and less from `stretched` on, and takes the boot off again where the leg is `straight`.
 */
const LEG = { close: 0.46, sets: 0.62, stretched: 0.74, straight: 0.84 } as const
/** The force comes up over so many seconds, sooner than with the hands: nobody has to bend down first. A push lasts no longer than this, if the rock moves. */
const PUSHES = { rises: 0.2, seconds: 1.1 } as const
/** Between two pushes the walker steps up to the rock: so fast for every metre that is missing, 1/s, and no faster than this, m/s. During a push the body goes along with this share of the speed of the rock. */
const STEPS = { rate: 6, fastest: 1.3, still: 0.04, along: 0.85 } as const
/** Whoever pushes with a leg leans ahead over the other one, metres: this share of it as soon as the boot is on its way. */
const LEANS = { ahead: 0.09, down: 0.05, atOnce: 0.4 } as const
/** The boot comes off when the leg is that far on the way from `stretched` to `straight`, 0..1: the last bit of it has no strength. */
const SPENT = 0.75
/** The body feels how hard it is within a moment, per second. */
const FEELS = 7
/** Slower than this a rock does not move, m/s. */
const STUCK = 0.03
const STANDS = vec3(0, 0, 0)

const halfOf = ({ shape, scale: size }: Item): number => (shape.kind === 'rock' ? shape.radii.y * size : 0)
const speedOf = ({ body }: Item): number => { const { x, z } = body.linvel(); return Math.hypot(x, z) }

/** Somebody who pushes a rock with a boot: again and again they set the sole against it, stretch the leg, take the foot off and step closer. */
export class BootPush implements Effort {
  readonly item: Item | null
  leaning = 0
  strain = 0
  stuck = 0
  /** Direction of the push and upward, seen from the rock when the boot was set on it. */
  private grip: { readonly into: Vec3; readonly up: Vec3 } | null = null

  constructor(private readonly footwork: Footwork, private readonly player: Player, private readonly rock: Pushable) {
    this.item = rock === 'boulder' ? null : rock
  }

  /** One step further, for somebody who looks in this direction. Returns false when the rock is out of reach, or behind the back. */
  step(yaw: number): boolean {
    const { footwork, rock, item } = this
    const ahead = this.aheadFor(yaw)
    const sole = footwork.soleOn(rock)
    if (!footwork.canKick || !sole || isOutOfReach(this.player.feet, yaw, item?.body.worldCom() ?? sole, ahead)) return false
    const far = dot(sub(sole, this.player.feet), ahead)
    if (footwork.isAgainst === null) this.set(ahead, far)
    else if (footwork.isAgainst) this.push(ahead, far)
    return true
  }

  /** How fast the feet go, in the direction of the view, m/s: up to the rock, and along with it while the leg pushes. */
  paceFor(yaw: number): Vec3 {
    const ahead = this.aheadFor(yaw)
    if (this.footwork.isAgainst) return scale(ahead, this.item ? STEPS.along * speedOf(this.item) : 0)
    const [sole, look] = [this.footwork.soleOn(this.rock), aheadOf(yaw)]
    if (!sole) return STANDS
    // Behind the rock as the eyes see it: whoever turns walks around it.
    const back = this.item ? length(sub({ ...sole, y: 0 }, { ...this.item.body.worldCom(), y: 0 })) : 0
    const place = sub(this.item ? this.item.body.worldCom() : sole, scale(look, back + LEG.close))
    const pace = scale({ ...sub(place, this.player.feet), y: 0 }, STEPS.rate)
    // Nobody steps back for it.
    const forward = add(pace, scale(look, Math.max(0, -dot(pace, look))))
    const speed = length(forward)
    return speed < STEPS.still ? STANDS : scale(forward, Math.min(1, STEPS.fastest / speed))
  }

  /** How far the body leans over the other leg, with all that the strain does to it. */
  bendFor(yaw: number): Vec3 {
    const ahead = this.aheadFor(yaw)
    const leans = this.footwork.isAgainst === null ? 0 : lerp(LEANS.atOnce, 1, smoothstep(0, PUSHES.rises, this.leaning))
    return add(add(scale(ahead, LEANS.ahead * leans), vec3(0, -LEANS.down * leans, 0)), strained(this, ahead))
  }

  end(): void { this.takeOff() }

  private aheadFor(yaw: number): Vec3 { return awayFrom(this.player.feet, this.rock, yaw) }

  private set(ahead: Vec3, far: number): void {
    this.strain = lerp(this.strain, 0, ease(FEELS, STEP))
    if (far > LEG.sets) return this.footwork.keepLeg()
    if (!this.footwork.setAgainst(this.rock)) return
    const back = this.item && quatInverse(this.item.body.rotation())
    this.grip = back && { into: rotate(back, ahead), up: rotate(back, vec3(0, 1, 0)) }
    this.leaning = 0
  }

  private push(ahead: Vec3, far: number): void {
    const { item, grip } = this
    this.leaning += STEP
    const lean = smoothstep(0, PUSHES.rises, this.leaning)
    const isMoving = item !== null && canMove(item.mass)
    const force = item && grip && isMoving
      ? pushOn(item, { ...grip, way: ahead, ahead, strength: STRENGTH.most * lean * heaving(this.leaning), reach: 1 - smoothstep(LEG.stretched, LEG.straight, far), half: halfOf(item) }, STEP) / STRENGTH.most
      : lean
    this.strain = lerp(this.strain, clamp(force, 0, 1), ease(FEELS, STEP))
    const isStuck = !item || speedOf(item) < STUCK
    this.stuck = isStuck && this.leaning > PUSHES.rises ? this.stuck + STEP : 0
    if (far >= lerp(LEG.stretched, LEG.straight, SPENT) || (!isStuck && this.leaning > PUSHES.seconds)) this.takeOff()
  }

  private takeOff(): void {
    if (this.item && this.footwork.isAgainst && this.leaning > 0 && canMove(this.item.mass)) letGoOf(this.item)
    this.footwork.takeOff()
    this.leaning = 0
  }
}
