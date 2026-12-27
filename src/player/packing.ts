import { vec3, type Vec3 } from '../core/math'
import type { Item, PhysicsWorld } from '../physics/physicsWorld'
import { inPack, turnFor } from './carrying'
import type { View } from './hands'
import { bendAt, carryOn, fromGround, fromHand, isDone, isGivenUp, isHeld, placeOn, type PickUp } from './pickUp'
import { SIDES, type Side } from './skeleton'
import { bothBends } from './stoop'

/** Things on their way into the backpack. */
export type Stowings = Readonly<Record<Side, PickUp | null>>
const NOTHING: Stowings = Object.freeze({ left: null, right: null })

/** Brings things into the backpack, one after the other with each hand. For the player they are in there from the beginning. */
export class Packing {
  private busy: Stowings = NOTHING
  /** The left hand fetches them as soon as it is free. */
  private waiting: readonly Item[] = []

  /** `givesUp` hears about things that no hand could take: they stay where they lie. */
  constructor(private readonly world: PhysicsWorld, private readonly givesUp: (item: Item) => void) {}

  get work(): Stowings { return this.busy }
  get items(): readonly Item[] { return [...SIDES.flatMap((side) => this.busy[side]?.item ?? []), ...this.waiting] }
  has(item: Item): boolean { return this.items.includes(item) }
  /** The left hand picks something up, or is about to. */
  get isCollecting(): boolean { return this.busy.left !== null || this.waiting.length > 0 }

  /** Take something with the left hand, whatever the right one holds. */
  collect(item: Item): void { this.waiting = [...this.waiting, item] }

  /** The right hand brings what it has, or what it is reaching for. */
  bring(pickUp: PickUp, view: View): void {
    this.finish('right')
    this.busy = { ...this.busy, right: isHeld(pickUp) ? fromHand(pickUp, view) : pickUp }
  }

  /** Forget about a thing: it stays where it is. Returns what a hand was doing with it. */
  takeOut(item: Item): PickUp | null {
    this.waiting = this.waiting.filter((other) => other !== item)
    const side = SIDES.find((hand) => this.busy[hand]?.item === item)
    if (!side) return null
    const pickUp = this.busy[side]
    this.busy = { ...this.busy, [side]: null }
    return pickUp
  }

  /**
   * The right hand wants a thing back. Returns what it was doing with it, to go on from there, or that the thing still lies on the
   * ground. Null if it is in the backpack, or will be in a moment, because the left hand has it already.
   */
  takeBack(item: Item): PickUp | 'lies' | null {
    const { left } = this.busy
    if (!this.has(item) || (left?.item === item && isHeld(left))) return null
    const isRight = this.busy.right?.item === item
    const pickUp = this.takeOut(item)
    return isRight && pickUp ? pickUp : 'lies'
  }

  /** Returns how far the body has to bend for it. `isFree`: the left hand has nothing else to do. */
  step(view: View, dt: number, isFree: boolean): Vec3 {
    const [next, ...others] = this.waiting
    if (next && isFree && !this.busy.left) {
      this.waiting = others
      this.busy = { ...this.busy, left: fromGround(this.world, next, ['left'], turnFor(next, view, next.body.rotation(), 'left'), view) }
    }
    return SIDES.map((side) => this.move(side, view, dt)).reduce(bothBends)
  }

  /** Everything goes to the backpack, wherever that is on a body that may be bent for something else. */
  place(upright: View, bent: View): void {
    for (const side of SIDES) {
      const pickUp = this.busy[side]
      if (pickUp) this.busy = { ...this.busy, [side]: placeOn(pickUp, inPack(bent, side, pickUp.turn), upright, bent) }
    }
  }

  private move(side: Side, view: View, dt: number): Vec3 {
    const before = this.busy[side]
    if (!before) return vec3(0, 0, 0)
    const pickUp = carryOn(this.world, before, view, dt)
    this.busy = { ...this.busy, [side]: pickUp }
    if (isGivenUp(pickUp, view)) {
      this.takeOut(pickUp.item)
      this.givesUp(pickUp.item)
    } else if (isDone(pickUp)) this.finish(side)
    return bendAt(pickUp)
  }

  private finish(side: Side): void {
    const pickUp = this.busy[side]
    if (!pickUp) return
    this.busy = { ...this.busy, [side]: null }
    // Also in the middle of a blow it goes in the way it is held.
    pickUp.item.body.setRotation(pickUp.turn, false)
    this.world.setStored(pickUp.item, true)
  }
}
