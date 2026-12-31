import { add, clamp01, turnBetween, type Vec3 } from '../../core/math'
import { FILTER, STEP } from '../../physics/physicsWorld'
import { Aside } from '../../player/lookingAround'
import type { MoveIntent } from '../../player/player'
import { findSeat } from '../../player/seats'
import { aheadOnSeat, type Seat } from '../../player/sitting'
import { every } from './clock'
import { Handiwork } from './handiwork'
import { Pushing } from './pushing'
import type { Moment, Stage, System } from './stage'
import { Treading } from './treading'
import { Watching } from './watching'

/** How often somebody who moves looks for a seat, and somebody who stands and looks at the same place, seconds. */
const LOOKS = { often: 0.1, seldom: 0.6 } as const
/**
 * The ground is a seat only on a bank: with water in front that is no further away than `within` and at least so `deep`. And only for whoever
 * looks at the ground, further down than `below`: otherwise the hint would be there wherever somebody stands beside the stream. Metres, radians.
 */
const BANK = { within: 3, every: 0.3, deep: 0.03, below: -0.3 } as const
/** Somebody has moved: metres and radians. */
const MOVED = { by: 0.02, turned: 0.03 } as const
/** Slower than this they may sit down, and a little faster they are told that they could, m/s. */
const SLOW = { sits: 0.35, told: 0.5 } as const
/** Whoever asks for it on the way sits down as soon as they stand, if that is no later than this, seconds. */
const PATIENCE = 0.7
/**
 * Nobody sits down with the boots in deeper water than this, or where it comes closer to the seat than this. Whoever sits there already gets
 * up only when it has risen `more`: a wave is no flood. Metres.
 */
const WATER = { boots: 0.3, below: 0.05, more: 0.04 } as const
/** Nobody sits down on somebody else: metres from head to head, seen from above. */
const TAKEN = 0.55
/** A seat that is this much higher or lower than it was carries nobody any more, metres, and on the ground: soil gives way a little. */
const SHIFTED = 0.045
const DUG = 0.09
/** The forest gets used to somebody who sits still in so many seconds, and forgets that sooner. Not before they have come to rest there, as a share of the way down. */
const STILLNESS = { comes: 15, goes: 1.5, from: 0.95 } as const

/** The player sits down, and stands up again. The longer they sit the less the forest minds them. */
export class Sitting implements System {
  private offered: Seat | null = null
  /** The seat that they are on, on their way to, or leaving. */
  private taken: Seat | null = null
  /** Seconds that are left of a wish to sit. */
  private wish = 0
  private quiet = 0
  private seen: { readonly feet: Vec3; readonly yaw: number; readonly pitch: number } | null = null
  private readonly aside = new Aside()
  private readonly often = every(LOOKS.often)
  private readonly seldom = every(LOOKS.seldom)

  constructor(private readonly stage: Stage) {}

  get isSitting(): boolean { return this.stage.player.isSitting }
  /** There is a seat within reach. */
  get canSit(): boolean { return this.offered !== null }
  /** 0..1: how much the forest has forgotten that somebody is here. A camera on its flight is somewhere else. */
  get stillness(): number { return this.stage.get(Watching).onlooker ? 0 : this.quiet }
  /** Where they sit down, or null for somebody who does not, or who stands up again. */
  get seat(): Seat | null { return this.taken && !this.stage.player.isRising ? this.taken : null }

  /** The key for it: sit down, or stand up again. */
  switch(): void { if (!this.rise()) this.wish = PATIENCE }
  /** Stand up. False for somebody who stands. */
  rise(): boolean {
    if (!this.isSitting) return false
    this.stage.player.standUp()
    return true
  }

  /** Where the hands hold things while their owner looks around: in front of the body. */
  yawOfHands(yaw: number): number {
    const seat = this.stage.player.seatAt()
    return seat ? aheadOnSeat(seat, yaw, this.aside.now) : yaw
  }

  step({ intent, pitch }: Moment): void {
    const seat = this.stage.player.seatAt()
    if (seat) this.aside.toward(seat.yaw, intent.yaw, STEP)
    else this.aside.forget()
    if (seat && this.taken) this.stay(this.taken)
    else this.look(intent, pitch)
    const isStill = seat !== null && seat.share > STILLNESS.from && !this.stage.player.isRising
    this.quiet = clamp01(this.quiet + STEP * (isStill ? 1 / STILLNESS.comes : -1 / STILLNESS.goes))
  }

  /** What they sit on may roll away or be taken, and the stream may rise. */
  private stay(seat: Seat): void {
    this.offered = null
    this.wish = 0
    if (this.often() && !(this.carries(seat) && this.isDry(seat, WATER.more))) this.rise()
  }

  private carries({ item, top, onGround }: Seat): boolean {
    // Somebody else may dig there.
    if (onGround) return Math.abs(this.stage.ground.heightAt(top.x, top.z) - top.y) < DUG
    // Trunks and boulders stay where they are.
    if (item === null) return true
    const { physics } = this.stage
    const hit = physics.isTaken(item) ? null : physics.castRay(add(top, { x: 0, y: SHIFTED, z: 0 }), { x: 0, y: -1, z: 0 }, 2 * SHIFTED, FILTER.boots)
    return hit?.owner.type === 'item' && hit.owner.id === item && hit.distance > 0
  }

  private look(intent: MoveIntent, pitch: number): void {
    this.taken = null
    this.wish = Math.max(0, this.wish - STEP)
    const { player } = this.stage
    if (!this.isFree) { this.offered = null; return }
    if (this.wish > 0 && player.speed < SLOW.sits && intent.forward === 0 && intent.right === 0) return this.sitDown(intent.yaw, pitch)
    const [often, seldom] = [this.often(), this.seldom()]
    if (seldom || (often && this.hasMoved(intent.yaw, pitch))) this.offered = player.speed < SLOW.told ? this.find(intent.yaw, pitch) : null
  }

  /** On both feet, and with nothing else to do. */
  private get isFree(): boolean {
    const { player } = this.stage
    const [{ gear: { hands } }, { footwork }] = [this.stage.get(Handiwork), this.stage.get(Treading)]
    const areHandsFree = hands.state.mode !== 'dragging' && !hands.shaking && !hands.isStroking && !hands.isRaising
    return player.isGrounded && !player.isClimbing && !player.isCrouching && footwork.swingAt() === null && areHandsFree && !this.stage.get(Pushing).isPushing
  }

  private hasMoved(yaw: number, pitch: number): boolean {
    const [{ feet }, seen] = [this.stage.player, this.seen]
    if (seen && Math.hypot(feet.x - seen.feet.x, feet.z - seen.feet.z) < MOVED.by && Math.max(Math.abs(turnBetween(seen.yaw, yaw)), Math.abs(seen.pitch - pitch)) < MOVED.turned) return false
    this.seen = { feet, yaw, pitch }
    return true
  }

  private sitDown(yaw: number, pitch: number): void {
    this.wish = 0
    const seat = this.find(yaw, pitch)
    if (!seat || !this.stage.player.sitDown(seat, turnBetween(yaw, seat.yaw))) return
    // A throw that was being prepared is not one any more.
    this.stage.get(Handiwork).gear.cancel()
    this.taken = seat
    this.offered = null
  }

  private find(yaw: number, pitch: number): Seat | null {
    const { physics, player } = this.stage
    const seat = findSeat(physics, player.feet, yaw, this.stage.get(Treading).footwork.carrying, {
      bank: (at, out) => pitch < BANK.below && this.isBeforeWater(at, out),
      suits: (found) => this.isDry(found),
    })
    // Whoever stands before a seat that is taken is not sent to another one.
    return seat && !this.isOccupied(seat) ? seat : null
  }

  private isBeforeWater(at: Vec3, out: Vec3): boolean {
    const { sim } = this.stage.water
    for (let far: number = BANK.every; far <= BANK.within; far += BANK.every) if (sim.depthAt(at.x + out.x * far, at.z + out.z * far) > BANK.deep) return true
    return false
  }

  private isDry({ boots, top }: Seat, more = 0): boolean {
    const { sim } = this.stage.water
    const above = ({ x, y, z }: Vec3): number => (sim.surfaceAt(x, z) ?? -Infinity) - y
    return above(boots) < WATER.boots + more && above(top) < more - WATER.below
  }

  private isOccupied({ top }: Seat): boolean {
    return this.stage.companions.all.some(({ now: { feet, eyes } }) => Math.hypot(feet.x + eyes.x - top.x, feet.z + eyes.z - top.z) < TAKEN)
  }
}
