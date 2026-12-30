import RAPIER from '@dimforge/rapier3d-compat'
import { add, clamp, clamp01, ease, length, lerp, lerp3, minimumJerk, normalize, pulled, quatFromYaw, rotate, scale, smoothstep, sub, vec3, type Moving, type Vec3 } from '../core/math'
import { FILTER, STEP, type Item, type PhysicsWorld } from '../physics/physicsWorld'
import { poseOf } from '../physics/touching'
import { aimAt } from './aiming'
import { blowAt, isOver } from './blow'
import { carriedBy, heldAt, holdOf, inPack, mixHolds, placeOf, turnFor, type Hold } from './carrying'
import { beginStroke, digOn, downOf, isStroking, secondsToLand, soilOn, type Digging } from './digging'
import { beginDragging, dragOn, type Dragging } from './dragging'
import type { Lunge } from './gait'
import { graspOf } from './grasp'
import { ONE_ARM, TWO_HANDED } from './grips'
import { beginComing, comeCloser, paceCloser, type Coming } from './comingCloser'
import { bendToLay, beginLaying, isLaid, laidAt, layOn, stillLifted, type Laying } from './layingDown'
import { NO_LEAD, type Lead } from './leading'
import { beginLaunch, fallsFrom, launchAt, safeRelease, seenInHand, setDownFrom, spinOf, windUp, type InHand, type Launch } from './launch'
import { stepBeside, stepFor } from './lunge'
import { Packing, type Stowings } from './packing'
import { ALMOST_UPRIGHT, bendAt, carryOn, fasten, fromGround, fromHand, fromPack, goalOf, hasBegun, isGivenUp, isHeld, isInReach, liftedAt, placeOn, type PickUp } from './pickUp'
import type { Prop } from './propping'
import { heldBack, turnToWood } from './pulling'
import { beginRaising, bendRaising, isLeft, isRaised, raisedAt, raiseOn, type Raising } from './raising'
import { beginShaking, isLetGo, isShaken, pushOf, reachedTrunk, type Shaking } from './shaking'
import { beginShoving, bentAgainst, endShoving, hangingFrom, isBoulderAhead, paceBehind, shoveOn, type Pushable, type Shoving } from './shoving'
import { alongOf, bendForStroke, firstStroke, followSpot, keepShovel, ROOM_ENOUGH, roomAfter, roomBelow, shovelAt, shovelCarried, sideUp, spotNow, turnToShovel } from './shovelling'
import { SIDES, type BonePose, type Side } from './skeleton'
import { asFarAsPossible, bendTo, bothBends, levelAhead, withRoom, yawOf } from './stoop'
import { roomBeside } from './strokePose'
import { Unbroken } from './unbroken'

export { THROW } from './launch'

export interface View { readonly eye: Vec3; readonly direction: Vec3 }

export type AimTarget =
  | { readonly type: 'item'; readonly id: number; readonly point: Vec3 }
  | { readonly type: 'tree'; readonly id: number; readonly point: Vec3 }

export type HandState =
  | { readonly mode: 'empty' }
  | { readonly mode: 'holding'; readonly itemId: number }
  | { readonly mode: 'dragging'; readonly itemId: number }

const EMPTY: HandState = Object.freeze({ mode: 'empty' })
const ZERO = vec3(0, 0, 0)
const NO_BLOW = Object.freeze({ drawn: 0, struck: 0 })
/** The arm that reaches into the backpack, as if the thing lay ahead of it. */
const FROM_PACK = vec3(0, -0.4, -0.9)

/** Lifted this far, a thing can be thrown and used for a blow. */
const READY = 0.9
/** How fast the arm follows the strength of a throw, the body leans and turns with it, and stands straight again. Per second. */
const RATE = { winding: 16, leaning: 13, turning: 18, straightening: 8 } as const
/** An arm is never drawn back, or taken back from there, in less than this time: share of the way per second. */
const WINDING = 5
/**
 * Shoulders of somebody who throws: drawn back, and as far around as they get behind the arm, radians. With two hands hardly at
 * all. `opening`: their rate during the throw, by its length. Then they are level when the hand opens, and still turning.
 */
const TWIST = { back: 0.6, through: 0.5, heavy: 0.12, opening: 2.25 } as const
/** The body goes on for this long after the hand has opened, seconds. */
const THROUGH = 0.28
/** The whole body helps: back a little and forward again in a throw, and into the knees with something heavy. Metres. */
const LEAN = { back: 0.05, into: 0.12, down: 0.09 } as const
/** Whoever drags wood goes slower for every kilogram of it: shares of the usual speed. */
const DRAGGED = { perKilogram: 0.045, least: 0.57, most: 0.92 } as const
/** Whoever carries a heavy stone stays behind its weight: metres for every kilogram, and at most. */
const AGAINST = { perKilogram: 0.002, most: 0.06 } as const
/** Nobody walks fast while bending down: share of the speed that is left, but never less than this, m/s, and how far bent it counts fully, metres. */
const BENT = { share: 0.3, least: 0.6, from: 0.5 } as const
/** Between a thing that is picked up with a bent back and one that is lifted with the knees, kilograms. */
const LIGHT = { from: 2, to: 9 } as const
/** Whoever pulls wood bends mostly the back: with bent knees nobody walks. Only for what is really heavy the knees have to help, kilograms. */
const PULLING = { light: 0.85, heavy: 0.4, from: 20, to: 45 } as const
/** Whoever digs bends back and knees. */
const DIGGING = 0.5
/** Whoever pushes a rock has the back nearly level and the legs behind it. */
const PUSHING = 0.8
/** Whoever pushes without a foot forward still faces the rock. */
const FACES: Lunge = { side: 'left', by: ZERO, both: ZERO }
/** And whoever pushes with a leg bends for that so fast, per second. */
const BRACES = 12
/** Whoever throws takes a step, too: for an arm that is drawn back this far, and its length, metres. */
const THROWING = { from: 0.25, step: 0.3 } as const
const [LEFT, RIGHT]: readonly (readonly Side[])[] = [['left'], ['right']]
const handsFor = (item: Item): readonly Side[] => (item.kind === 'rock' && item.mass > TWO_HANDED ? SIDES : RIGHT)
const shouldersIn = (item: Item | null): number => ((item?.mass ?? 0) > TWO_HANDED ? TWIST.heavy : 1)
/** Nobody is faster than this: it was a jump to another place, m/s. */
const FASTEST = 9
const speedBetween = (from: Vec3, to: Vec3, dt: number): Vec3 => {
  const speed = vec3((to.x - from.x) / dt, 0, (to.z - from.z) / dt)
  return length(speed) < FASTEST ? speed : ZERO
}

/** Everything that the hands are doing, for those who draw them. */
export interface HandWork {
  readonly taken: PickUp | null
  readonly dragging: Dragging | null
  readonly launch: Launch | null
  /** Wood that is just being stood up. */
  readonly raising: Raising | null
  /** Something that is being laid down. */
  readonly laying: Laying | null
  /** How the thing in the hand is held. A shovel has its own way. */
  readonly hold: Hold | null
  readonly stowing: Stowings
  readonly shaking: Shaking | null
  readonly shove: Shoving | null
  /** 0..1: how much the right forearm goes on in the direction of the handle of a shovel. */
  readonly forearm: number
}

/** What the player's hands do: aim, take, carry, throw and drag. */
export class Hands {
  private current: HandState = EMPTY
  /** The thing in the hand, from the moment when the hand reaches out for it. */
  private taken: PickUp | null = null
  /** It was taken after the last step, from where it lies or from the backpack. */
  private fresh: 'ground' | 'pack' = 'ground'
  private dragged: Dragging | null = null
  /** Where the wood was grabbed. */
  private grabbed: Vec3 = ZERO
  private launch: Launch | null = null
  private raising: Raising | null = null
  /** Wood that stands since the last step. */
  private stood: Item | null = null
  /** It is no longer what the player holds, but the hands still have to lay it down. */
  private laying: Laying | null = null
  /** Where the player looked when they asked for that. The left hand has to finish first: a body bends down to one place at a time. */
  private toLay: View | null = null
  /** The feet go there first, because the hands do not get to where it is to lie. */
  private coming: Coming | null = null
  /** The thing in the hand as the player saw it after the last step. */
  private inHand: { readonly item: Item; readonly seen: InHand } | null = null
  /** Strength of a throw that waits until the thing is in the hand. */
  private pending: number | null = null
  private readonly packing: Packing
  private digging: Digging | null = null
  /** Room below the shovel, and below the shoulders where the blade goes back beside the body, metres. */
  private room = { below: ROOM_ENOUGH, beside: ROOM_ENOUGH }
  /** Seconds since a blow began. */
  private swing: number | null = null
  private shake: Shaking | null = null
  private shove: Shoving | null = null
  /** Where the walker wants to go with the rock that the hands are on. */
  private leading: Lead = NO_LEAD
  /** How far the body bends for a leg that pushes, and how far it will. */
  private braced = ZERO
  private bracing = ZERO
  /** 0..1: how far the arm is drawn back for a throw. */
  private wound = 0
  /** The last throw as long as the body still goes on with it: seconds left, strength 0..1, and with how much of the shoulders. */
  private after = { left: 0, strength: 0, shoulders: 1 }
  /** The shoulders are turned to the left by this, now and one step ago, radians. */
  private shoulders: Moving = { at: 0, speed: 0 }
  private twistBefore = 0
  /** The whole body leans this far, metres. */
  private lean: Vec3 = ZERO
  /** How far the body is bent, now and one step ago. */
  private bends: readonly [now: Vec3, before: Vec3] = [ZERO, ZERO]
  /** Whatever it bends for can be broken off at any moment. */
  private readonly bending = new Unbroken()
  /** All of it that is not for the thing in the right hand, which goes down and up with the body then. */
  private elsewhere: Vec3 = ZERO
  private stepped: Lunge | null = null
  private stooped = 0
  private burden = 0
  private view: View | null = null
  /** Speed of the player over the ground, m/s. */
  private moving: Vec3 = ZERO

  /** `givesUp` hears about things that were to be packed, but that no hand could take. */
  constructor(private readonly world: PhysicsWorld, givesUp: (item: Item) => void = () => {}) { this.packing = new Packing(world, givesUp) }

  get state(): HandState { return this.current }
  get work(): HandWork {
    const { taken, item, laying } = this
    const held = laying?.item ?? (taken && item)
    return {
      taken, dragging: this.dragged, launch: this.launch, raising: this.raising, laying, stowing: this.packing.work, shaking: this.shake, shove: this.shove, forearm: alongOf(this.digging),
      hold: held && held.kind !== 'shovel' ? this.holding(held) : null,
    }
  }

  get item(): Item | null {
    return this.current.mode === 'empty' ? null : (this.world.items.get(this.current.itemId) ?? null)
  }
  /** All that these hands have, or are about to take: held, pulled, just being thrown, laid down or stood up, or on its way into the backpack. */
  get things(): readonly Item[] { return [this.item, this.launch?.item, this.laying?.item, this.raising?.item, ...this.packing.items].flatMap((item) => item ?? []) }
  /** A branch or a log in both hands: it is pulled over the ground, or stood up. */
  get pulling(): Item | null {
    if (this.current.mode === 'dragging') return this.item
    return this.raising?.item.kind === 'branch' ? this.raising.item : null
  }
  /** The same without what is pulled, and without what no hand has taken out of the backpack yet. */
  get carrying(): readonly Item[] {
    const { pulling } = this
    return this.things.filter((item) => item.body.isEnabled() && item !== pulling)
  }
  /** What hangs in these hands. Not what they only reach for, and no branch: one end of it stays on the ground, whether it is pulled or stood up. */
  get aloft(): readonly Item[] {
    const { taken, launch, laying, raising, packing: { work } } = this
    const held = [taken, work.left, work.right].flatMap((pickUp) => (pickUp && isHeld(pickUp) ? [pickUp.item] : []))
    return [...held, launch?.item, laying?.item, raising?.item.kind === 'stick' ? raising.item : null].flatMap((item) => item ?? [])
  }
  /** The thing is in front of the body, and no hand is missing: nobody strikes with what still lies on the ground. */
  get isReady(): boolean {
    const { taken, packing } = this
    return taken !== null && liftedAt(taken) > READY && !(packing.isCollecting && taken.hands.includes('left'))
  }
  /** The left hand is free to pack something, or can let go of what both hold. */
  get canCollect(): boolean { return (this.item?.mass ?? 0) <= ONE_ARM }
  /** A stroke of the shovel takes both hands: it waits until the left one has picked up what it was sent for, and the other way round. */
  /** The left hand is on its way with something that goes into the backpack. */
  get isCollecting(): boolean { return this.packing.isCollecting }
  get canDig(): boolean { return this.isReady && !this.isStroking && !this.packing.isCollecting }
  /** A throw waits until the thing is there. */
  get isThrowing(): boolean { return this.pending !== null }

  /** The thing that would react to the action key. */
  aim(view: View): AimTarget | null {
    return aimAt(this.world, {
      eye: add(view.eye, this.bends[0]), view, busy: new Set(this.things.map(({ id }) => id)),
      isInReach: (item) => this.waysToTake(item).every((hands) => isInReach(this.world, item, hands, view)),
    })
  }

  /** The hands that may come for a thing. While the right one still packs something, the left one fetches what is put away at once. */
  private waysToTake(item: Item): readonly (readonly Side[])[] {
    if (this.item) return [LEFT]
    return this.packing.work.right ? [handsFor(item), LEFT] : [handsFor(item)]
  }

  /** Reach for a rock or a stick, or for a branch or a log at the given world point. Without a point it comes from the backpack. */
  take(id: number, point?: Vec3): 'held' | 'dragging' | null {
    const item = this.world.items.get(id)
    if (!item || this.current.mode !== 'empty' || [this.launch, this.laying, this.raising].some((work) => work?.item === item) || this.world.isTaken(id)) return null
    this.taken = this.dragged = null
    if (item.shape.kind === 'branch' || item.shape.kind === 'log') {
      this.grabbed = point ?? item.body.translation()
      item.body.wakeUp()
      this.current = { mode: 'dragging', itemId: id }
      return 'dragging'
    }
    this.current = { mode: 'holding', itemId: id }
    // Whatever was still on its way into the backpack comes back from there.
    const back = this.packing.takeBack(item)
    this.fresh = point || back ? 'ground' : 'pack'
    if (back && back !== 'lies') this.taken = this.view && isHeld(back) ? fromHand(back, this.bentOver(this.view)) : back
    return 'held'
  }

  /** Take something with the left hand and put it into the backpack, whatever the right one holds. */
  collect(item: Item): void { this.packing.collect(item) }

  /** Empty the hands without dropping anything: the thing goes into the backpack. */
  putAway(): Item | null {
    const { item, view, taken } = this
    if (!item || this.current.mode !== 'holding') return null
    // What no hand has taken out yet stays in the backpack, and what the left one is bringing there needs no other.
    const isInside = this.fresh === 'pack' && !(taken && isHeld(taken))
    // The right hand still packs the thing before, lays it down or stands it up: then the left one fetches this one.
    const isWaiting = (this.packing.work.right !== null || this.laying !== null || this.raising !== null) && !(taken && hasBegun(taken))
    if (!isInside && isWaiting) this.packing.collect(item)
    else if (view && !isInside) this.packing.bring(this.asHeld(taken ?? this.begin(item, view), view), this.bentOver(view))
    else if (!this.packing.has(item)) this.world.setStored(item, true)
    this.letGo()
    return item
  }

  /** Another player was faster and has the thing: let go of it without moving it. */
  forget(id: number): void {
    const item = this.world.items.get(id)
    if (!item) return
    if (this.item === item) this.letGo()
    if (this.launch?.item === item) this.launch = null
    if (this.raising?.item === item) this.raising = null
    if (this.laying?.item === item) this.laying = null
    this.packing.takeOut(item)
    // Unless that player carries it, it is a thing of the world again.
    if (item.body.isKinematic() && !this.world.isCarried(id)) this.setLoose(item)
  }

  /** Hands move on a shovel while they carry it, and on nothing else. */
  private asHeld(taken: PickUp, view: View): PickUp {
    if (taken.item.kind !== 'shovel' || liftedAt(taken) < 1) return taken
    return { ...taken, grasp: keepShovel(poseOf(taken.item), this.bentOver(view), this.shoulders.at, sideUp(taken.grasp), alongOf(this.digging)) }
  }
  /** What a player sees who is bent as far as after the last step. */
  private bentOver({ eye, direction }: View): View { return { eye: add(eye, this.bends[0]), direction } }

  /** The wood in the hands can be stood up now: they have closed around it. */
  get canRaise(): boolean {
    return this.raising === null && (this.current.mode === 'dragging' ? this.dragged !== null && this.dragged.lift !== null : this.current.mode === 'holding' && this.isReady)
  }
  /** Wood is on its way up. */
  get isRaising(): boolean { return this.raising !== null }
  /** Stand it up like this. */
  raise(to: Prop): void {
    const { item, view, taken, dragged } = this
    const held = taken?.grasp ?? dragged?.pull
    if (!item || !view || !held || !this.canRaise) return
    fasten(this.world, item)
    this.letGo()
    this.raising = beginRaising(item, to, held, this.bentOver(view))
  }
  /** Wood that stands since the last call. */
  takeStood(): Item | null {
    const { stood } = this
    this.stood = null
    return stood
  }

  /** One stroke of the shovel at a spot on the ground. Returns the seconds until the blade is in it, or until soil falls onto it. */
  startStroke(action: Digging['action'], spot: Vec3): number {
    const { digging, view } = this
    if (view && !digging) this.room = { ...this.room, beside: roomBeside(this.world, view) }
    const first = view ? firstStroke(action, spot, view, this.room.beside) : beginStroke(null, action, spot, spot, 0)
    this.digging = digging && view ? beginStroke(digging, action, spot, spotNow(digging, view), length(bendForStroke(first, view, this.room.beside))) : first
    return secondsToLand(this.digging)
  }
  /** This stroke has only so much soil to do with, 0..1 of a full blade. */
  fillBlade(load: number): void { if (this.digging) this.digging = { ...this.digging, load: clamp01(load) } }
  /** 0..1: how much soil lies on the blade at the moment. */
  get soilOnBlade(): number { return this.digging ? soilOn(this.digging) : 0 }
  get isStroking(): boolean { return this.digging !== null && isStroking(this.digging) }
  startSwing(): void { this.swing = 0 }
  get isSwinging(): boolean { return this.swing !== null }
  /** Take hold of the trunk that was seen at this point, unless the hands are at one already. */
  startShake(point: Vec3): void {
    if (!this.view || this.shake || this.shove) return
    const eye = add(this.view.eye, this.bends[0])
    const way = sub(point, eye)
    this.shake = beginShaking(point, this.world.castRay(eye, normalize(way), length(way) + 0.1, FILTER.solid)?.segment ?? null, this.view)
  }
  get shaking(): Shaking | null { return this.shake }

  /** Whether there is a boulder or a wall in front of the hands. `feet`: the height that the player stands at. */
  meetsBoulder(feet: number): boolean { return this.view !== null && isBoulderAhead(this.world, this.view, feet) }
  /** Lean against a rock and push it, or pull it along, until `stopShove`. `feet`: the height that the player stands at. Returns whether hands are free for it. */
  startShove(rock: Pushable, feet: number): boolean {
    const { view } = this
    if (!view || this.shake || this.current.mode !== 'empty') return false
    this.shove = beginShoving(this.world, rock, view, feet, this.leading)
    return this.shove !== null
  }
  /** Where the walker wants to go: that decides whether the rock is pushed or pulled. */
  lead(lead: Lead): void { this.leading = lead }
  stopShove(): void {
    if (this.shove) endShoving(this.shove)
    this.shove = null
  }
  get shoving(): Shoving | null { return this.shove }
  /** The body bends this far for what a leg does, metres. */
  brace(bend: Vec3): void { this.bracing = bend }
  /** How fast the feet go along with the rock, m/s. Null for somebody who does not push. */
  get shovePace(): Vec3 | null { return this.shove && this.view && paceBehind(this.shove, this.view) }

  /** How far the upper body is bent toward what the hands do, between the last two steps. */
  bendAt(alpha = 1): Vec3 { return lerp3(this.bends[1], this.bends[0], alpha) }
  /** 0..1: for something light people bend the back, for a load the knees. */
  get stoop(): number { return this.stooped }
  /** What hangs in front of the body or pulls at it, kilograms: it would pull somebody over who does not lean back. */
  get load(): number { return this.burden }
  /** Somebody who bends far ahead, or throws, puts one foot forward. */
  get lunge(): Lunge | null { return this.stepped }
  /** The shoulders are turned to the left by this, between the last two steps: back for a throw, and through with the arm. Radians. */
  twistAt(alpha = 1): number { return lerp(this.twistBefore, this.shoulders.at, alpha) }
  /** 0..1: the arm is drawn back, and the other one points to where the thing is to fly. */
  get drawn(): number { return this.wound }

  /** Speed factor for a player who carries, drags or bends down and walks along `way`, and who would walk with this speed otherwise, m/s. */
  slowdown(way: Vec3 = ZERO, speed = Infinity): number {
    const { item, view, dragged } = this
    const bent = lerp(1, clamp(BENT.least / speed, BENT.share, 1), clamp01(length(this.bends[0]) / BENT.from))
    if (!item) return bent
    if (this.current.mode !== 'dragging') return Math.min(bent, clamp(1 - item.mass * 0.014, 0.6, 1))
    return clamp(1 / (1 + item.mass * DRAGGED.perKilogram), DRAGGED.least, DRAGGED.most) * (view && dragged ? heldBack(this.world, item, dragged.pull, view, way) : 1)
  }

  /** `charge` 0..1 is the strength of the throw that is being prepared. */
  step(view: View, dt: number, charge = 0): void {
    this.moving = this.view && dt > 0 ? speedBetween(this.view.eye, view.eye, dt) : ZERO
    this.view = view
    this.swing = this.swing === null || isOver(this.swing + dt) ? null : this.swing + dt
    // For a throw that has to wait the arm goes back as well.
    this.wound += clamp((windUp(Math.max(charge, this.pending ?? 0)) - this.wound) * ease(RATE.winding, dt), -WINDING * dt, WINDING * dt)
    this.after = { ...this.after, left: Math.max(0, this.after.left - dt) }
    const { item } = this
    const digging = this.digging && item?.kind === 'shovel' ? digOn(this.digging, dt) : null
    this.digging = digging && followSpot(digging, view, this.room.beside, dt)
    if (this.launch) this.launch = { ...this.launch, time: this.launch.time + dt }
    this.layNext(view, dt)
    const isBent = this.isStroking || this.laying !== null || this.raising !== null
    const aside = [this.push(view, dt), this.press(view, dt), this.standUp(view, dt)].reduce(bothBends, this.packing.step(view, dt, !isBent))
    const own = bothBends(this.digBend(view), item ? this.keep(item, view, dt) : ZERO)
    this.bend(view, aside, bothBends(own, this.lay(view, dt)), charge, dt)
    this.place(view, dt)
  }

  /** The body follows what the hands do: `own` for the thing in the right one, `aside` for everything else. */
  private bend(view: View, aside: Vec3, own: Vec3, charge: number, dt: number): void {
    const { item, taken, dragged, launch, laying } = this
    this.lean = lerp3(this.lean, this.leaning(view), ease(launch || charge > 0 ? RATE.leaning : RATE.straightening, dt))
    this.bending.fade(dt)
    this.bends = [asFarAsPossible(this.bending.follow(add(bothBends(aside, own), this.lean), dt)), this.bends[0]]
    this.elsewhere = sub(this.bends[0], own)
    this.stepped = this.stepAhead(view)
    this.stooped = lerp(this.stooped, this.lightness, ease(RATE.leaning, dt))
    const dragging = dragged?.pulled ?? (this.shove ? hangingFrom(this.shove) : 0)
    const carried = laying ? laying.item.mass * stillLifted(laying) : taken && item ? item.mass * liftedAt(taken) : dragging
    this.burden = lerp(this.burden, carried, ease(RATE.leaning, dt))
    this.twistBefore = this.shoulders.at
    this.shoulders = pulled(this.shoulders, this.turning, launch ? TWIST.opening / launch.seconds : RATE.turning, dt)
  }

  /** Everything that is held goes where the hands of this body are. */
  private place(view: View, dt: number): void {
    const { taken, pending } = this
    const bent = this.bentOver(view)
    this.room = {
      below: taken?.item.kind === 'shovel' ? roomAfter(this.room.below, roomBelow(this.world, this.leaned(view)), dt) : ROOM_ENOUGH,
      beside: this.digging ? roomAfter(this.room.beside, roomBeside(this.world, view), dt) : ROOM_ENOUGH,
    }
    this.packing.place(view, bent)
    if (taken) this.taken = placeOn(taken, this.carried(taken, view), view, bent)
    this.inHand = this.taken && isHeld(this.taken) ? this.seen(this.taken.item, bent, dt) : null
    if (this.launch) this.fly(this.launch, view)
    if (this.laying) this.bringDown(this.laying, view)
    if (pending !== null && this.isReady) this.throwHeld(view, pending, this.moving)
  }

  private seen(item: Item, view: View, dt: number): { readonly item: Item; readonly seen: InHand } {
    const { body } = item
    return { item, seen: seenInHand({ position: body.nextTranslation(), rotation: body.nextRotation() }, view, this.inHand?.item === item ? this.inHand.seen : null, dt) }
  }

  /** How far the body bends for everything that it does, from the first movement until it is almost upright again. */
  private reaching(view: View): Vec3 {
    const { digging, dragged, shove, laying, packing: { work: { left, right } } } = this
    const pickUps = [this.taken, left, right].flatMap((pickUp) => (pickUp ? [goalOf(pickUp)] : []))
    const stroke = digging && (isStroking(digging) || downOf(digging) > ALMOST_UPRIGHT) ? [this.strokeBend(view)] : []
    return [...pickUps, ...stroke, ...(dragged ? [dragged.goal] : []), ...(shove ? [shove.goal] : []), ...(laying ? [laying.bend] : [])].reduce(bothBends, this.bends[0])
  }

  /** People who use the right hand step forward with the left foot. */
  private stepAhead(view: View): Lunge | null {
    const { item, dragged, launch, wound, after } = this
    const step = stepFor(this.reaching(view), dragged ? dragged.pulled : (item?.mass ?? 0))
    if (step) return dragged && item && item.shape.kind !== 'rock' ? stepBeside(step, view, item, item.shape, this.stepped?.side ?? 'left') : step
    // Small steps to the side, behind a rock that hardly moves, would turn the hips away from it, and swing the bent body around with them.
    if (this.shove) return FACES
    const throwing = Math.max(wound, launch ? windUp(launch.charge) : 0, after.left > 0 ? after.strength : 0)
    const by = scale(levelAhead(view), THROWING.step)
    return throwing > THROWING.from ? { side: 'left', by, both: scale(by, 0.5) } : null
  }

  /** Carry or drag what the hands have. Returns how far the body has to bend for it. */
  private keep(item: Item, view: View, dt: number): Vec3 {
    return this.current.mode === 'dragging' ? this.drag(item, view, dt) : this.hold(item, view, dt)
  }

  /** These hands still throw something, lay it down, stand it up or bring it into the backpack: whatever comes next has to wait. */
  private areBusy(hands: readonly Side[]): boolean {
    return this.launch !== null || this.laying !== null || this.raising !== null || hands.some((side) => this.packing.work[side] !== null)
  }

  private begin(item: Item, view: View): PickUp {
    const turn = turnFor(item, view)
    const hands = handsFor(item)
    if (this.fresh === 'ground') return fromGround(this.world, item, hands, turn, view)
    const packed = (_: View, now: View): BonePose => inPack(now, 'right', turn)
    this.world.setStored(item, false)
    fasten(this.world, item)
    item.body.setTranslation(packed(view, this.bentOver(view)).position, false)
    return fromPack(item, graspOf(item, { lain: turn, held: turn, reach: FROM_PACK, hands, ...carriedBy(item, hands) }), hands, turn, packed)
  }

  private hold(item: Item, view: View, dt: number): Vec3 {
    // The left hand is still bringing it into the backpack.
    if (!this.taken && this.packing.has(item)) return ZERO
    const before = this.taken ?? this.begin(item, view)
    const isWaiting = !hasBegun(before) && this.areBusy(before.hands)
    this.taken = carryOn(this.world, before, view, isWaiting ? 0 : dt)
    if (isGivenUp(this.taken, view)) this.letGo()
    return this.taken ? bendAt(this.taken) : ZERO
  }

  /** Where the thing in the hand is, with everything that the arm and the body do at the moment. */
  private carried({ item, grasp, turn }: PickUp, upright: View): BonePose {
    if (item.kind === 'shovel') return shovelAt(upright, this.bends[0], this.digging, sideUp(grasp), this.room)
    const view = this.leaned(upright)
    const hold = this.holding(item)
    return heldAt(placeOf(item, view, hold, turn), grasp(1), view, hold, this.shoulders.at)
  }
  /** The view of somebody who puts the whole body into it, or bends down for something else. */
  private leaned({ eye, direction }: View): View { return { eye: add(eye, this.elsewhere), direction } }
  /** How far the body bends for the stroke, and how much of that it is bent now. */
  private strokeBend(view: View): Vec3 { return this.digging ? withRoom(this.world, view.eye, bendForStroke(this.digging, view, this.room.beside)) : ZERO }
  private digBend(view: View): Vec3 { return this.digging ? scale(this.strokeBend(view), downOf(this.digging)) : ZERO }

  private holding(item: Item): Hold {
    const { drawn, struck } = this.swing === null ? NO_BLOW : blowAt(this.swing)
    return mixHolds(mixHolds(holdOf(item, 'carried'), holdOf(item, 'drawn'), Math.max(this.wound, drawn)), holdOf(item, 'struck'), struck)
  }

  /** 1 for a stick, 0 for a load, and for a player who does not take anything. */
  private get lightness(): number {
    if (this.raising) return PULLING.light
    if (this.dragged) return lerp(PULLING.light, PULLING.heavy, smoothstep(PULLING.from, PULLING.to, this.item?.mass ?? 0))
    if (this.digging) return DIGGING * downOf(this.digging)
    if (this.shove) return PUSHING
    const item = this.laying?.item ?? this.packing.work.left?.item ?? (this.taken ? this.item : null)
    return item ? 1 - smoothstep(LIGHT.from, LIGHT.to, item.mass) : 0
  }

  /** Where the shoulders want to be turned. */
  private get turning(): number {
    const { launch, item, wound, after, dragged, view } = this
    const share = shouldersIn(launch?.item ?? item)
    if (launch) return share * TWIST.through * windUp(launch.charge)
    if (dragged && item && view) return turnToWood(dragged.pull, item, view)
    if (item?.kind === 'shovel') return turnToShovel(this.digging) * (this.taken ? liftedAt(this.taken) : 0)
    return after.left > 0 ? after.shoulders * TWIST.through * after.strength : -share * TWIST.back * wound
  }

  private leaning(view: View): Vec3 {
    const { item, taken, launch, laying, wound, after, burden } = this
    const flat = levelAhead(view)
    if (launch) return scale(flat, LEAN.into * windUp(launch.charge))
    if (after.left > 0) return scale(flat, LEAN.into * after.strength)
    const against = taken || laying ? Math.min(AGAINST.most, burden * AGAINST.perKilogram) : 0
    return add(scale(flat, -LEAN.back * wound - against), vec3(0, (item?.mass ?? 0) > TWO_HANDED ? -LEAN.down * wound : 0, 0))
  }

  private drag(item: Item, view: View, dt: number): Vec3 {
    if (item.shape.kind === 'rock') return ZERO
    const before = this.dragged ?? beginDragging(item, item.shape, this.grabbed, view)
    this.dragged = dragOn(this.world, item, before, { view, twist: this.shoulders.at, moving: this.moving, isWaiting: before.time === 0 && this.areBusy(SIDES) }, dt)
    if (!this.dragged) this.letGo()
    return this.dragged?.bend ?? ZERO
  }

  /** Wood on its way to where it will stand. There it stays by itself, and the hands let go. */
  private standUp(view: View, dt: number): Vec3 {
    if (!this.raising) return ZERO
    const raising = raiseOn(this.raising, view, { view: this.bentOver(view), twist: this.shoulders.at, isSettled: true }, dt)
    const { item } = raising
    this.raising = null
    if (isLeft(raising, view)) {
      this.setLoose(item)
      return ZERO
    }
    if (isRaised(raising)) {
      const { position, rotation } = raising.to
      this.release(item, position, ZERO, ZERO)
      item.body.setRotation(rotation, true)
      this.world.setFast(item, true)
      this.stood = item
      return ZERO
    }
    const { position, rotation } = raisedAt(raising)
    item.body.setNextKinematicTranslation(position)
    item.body.setNextKinematicRotation(rotation)
    this.raising = raising
    return bendRaising(this.world, raising, view, this.shoulders.at)
  }

  /** Whoever shakes a trunk leans on it and rocks to and fro. */
  private push(view: View, dt: number): Vec3 {
    const before = this.shake
    if (!before) return ZERO
    const shake = { ...before, time: before.time + (before.time === 0 && this.areBusy(SIDES) ? 0 : dt) }
    this.shake = isShaken(shake) || isLetGo(shake, view) ? null : shake
    const leaned = add(withRoom(this.world, view.eye, bendTo(view, shake.grips)), scale(levelAhead(view), pushOf(shake)))
    return this.shake ? scale(leaned, minimumJerk(reachedTrunk(shake))) : ZERO
  }

  /** Whoever pushes or pulls a rock bends down to it. The hands let go of it when they get something else to do. */
  private press(view: View, dt: number): Vec3 {
    this.braced = lerp3(this.braced, this.bracing, ease(BRACES, dt))
    const before = this.shove
    if (!before) return this.braced
    const isBusy = this.areBusy(SIDES)
    const isNeeded = (isBusy && before.time > 0) || this.isStroking || this.current.mode !== 'empty'
    this.shove = isNeeded ? null : shoveOn(this.world, before, { view, lead: this.leading, isWaiting: isBusy }, dt)
    return this.shove ? bentAgainst(this.shove, view) : ZERO
  }

  /** Let go softly, or lay it down `exactly` where the player looks. Returns the item id, if there was one. */
  drop(view: View, exactly = false): number | null {
    const { item, taken } = this
    if (!exactly || !item || item.kind === 'shovel' || !taken || !isHeld(taken)) return this.open(view)
    this.toLay = this.bentOver(view)
    this.coming = beginComing(this.world, view, this.toLay)
    // The last word counts, not a throw that was asked for before.
    this.pending = null
    this.layNext(view, 0)
    return item.id
  }
  /**
   * Where the feet have to go, m/s, before the hands can lay a thing where the player looked. Null if they need not go anywhere, and while the
   * other hand collects something: nobody watches the way meanwhile.
   */
  get layPace(): Vec3 | null { return this.coming && this.view && !this.packing.isCollecting ? paceCloser(this.coming, this.view) : null }
  /** The player does not want to lay it down any more, unless that has begun already. */
  keepIt(): void { this.toLay = this.coming = null }

  /** The hands open where they are. */
  private open(view: View): number | null {
    const { item, taken, current: { mode } } = this
    this.letGo()
    if (!item) return null
    // What still lies on the ground stays there, and what is still in the backpack appears in front of the player.
    if (mode === 'holding' && taken && isHeld(taken)) this.setDown(item, view, fallsFrom(this.world, item, view))
    else if (mode === 'holding' && this.fresh === 'pack') this.setFree(item, view)
    return item.id
  }

  /** Only now is the place looked for: what the left hand has just taken away is no longer there. */
  private layNext(view: View, dt: number): void {
    const { toLay, taken } = this
    if (!toLay || !taken || this.packing.isCollecting || this.isComing(view, dt)) return
    const laying = beginLaying(this.world, taken, this.heldNow(taken, view), view, toLay)
    if (!laying) {
      this.open(view)
      return
    }
    this.letGo()
    this.laying = laying
  }

  /** Whether the feet are still on their way to where it is to lie. */
  private isComing(view: View, dt: number): boolean {
    const now = this.coming && comeCloser(this.coming, view, dt)
    if (now === 'away') this.keepIt()
    else this.coming = now === 'there' ? null : now
    return now === 'away' || this.coming !== null
  }

  /** Where a thing is, and its speed, seen by the same player standing upright, and how far it has been lifted. */
  private heldNow(taken: PickUp, view: View): Pick<Laying, 'from' | 'lifted'> {
    const [now, before] = this.bends
    const seen = this.inHand?.item === taken.item ? this.inHand.seen.speed : ZERO
    // Whoever still lifts it moves up together with it.
    const rising = rotate(quatFromYaw(-yawOf(view)), scale(sub(now, before), 1 / STEP))
    return { from: { ...seenInHand(poseOf(taken.item), view, null, 0), speed: add(seen, rising) }, lifted: liftedAt(taken) }
  }

  /** Go on with laying something down. Returns how far the body has to bend for it. */
  private lay(view: View, dt: number): Vec3 {
    const { laying } = this
    if (!laying) return ZERO
    this.laying = layOn(this.world, laying, view, dt)
    if (!this.laying) this.setDown(laying.item, view, fallsFrom(this.world, laying.item, view))
    return this.laying ? bendToLay(this.laying) : ZERO
  }

  private bringDown(laying: Laying, view: View): void {
    const { item: { body } } = laying
    const { position, rotation } = laidAt(laying, view)
    body.setNextKinematicTranslation(position)
    body.setNextKinematicRotation(rotation)
    if (!isLaid(laying)) return
    this.laying = null
    this.release(laying.item, position, ZERO, ZERO)
  }

  private letGo(): void {
    this.current = EMPTY
    this.taken = this.toLay = this.coming = this.dragged = this.pending = this.digging = null
    this.swing = null
  }

  /** Throw the held item, or drop a dragged branch. The hand takes a moment until it lets go. */
  throwHeld(view: View, charge: number, carried: Vec3 = ZERO): number | null {
    const { item, taken } = this
    if (!item || this.current.mode !== 'holding' || item.kind === 'shovel') return this.drop(view)
    if (!taken || !this.isReady) {
      this.pending = charge
      return item.id
    }
    const [hold, bent] = [this.holding(item), this.bentOver(view)]
    const from = this.inHand?.item === item ? this.inHand.seen : seenInHand(poseOf(item), bent, null, 0)
    this.letGo()
    this.launch = beginLaunch(this.world, { item, grasp: taken.grasp, from, hold, turn: taken.turn, lifted: liftedAt(taken), charge, carried }, bent, this.shoulders.at)
    this.wound = 0
    return item.id
  }

  private fly(launch: Launch, view: View): void {
    if (launch.time >= launch.seconds) { this.finishLaunch(); return }
    const { position, rotation } = launchAt(this.world, launch, this.leaned(view), this.shoulders.at)
    launch.item.body.setNextKinematicTranslation(position)
    launch.item.body.setNextKinematicRotation(rotation)
  }

  /** The hand opens. The thing flies on from where it is: its first step in the air is as long as its last one in the hand. */
  private finishLaunch(): void {
    const { launch } = this
    this.launch = null
    if (!launch || !this.view) return
    const view = this.leaned(this.view)
    this.after = { left: THROUGH, strength: windUp(launch.charge), shoulders: shouldersIn(launch.item) }
    const twist = this.shoulders.at
    const { velocity } = launchAt(this.world, { ...launch, time: launch.seconds }, view, twist)
    this.release(launch.item, launch.item.body.translation(), velocity, spinOf(this.world, launch, view, twist))
  }

  private setLoose(item: Item): void {
    item.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
    this.world.setItemCollisions(item, true)
  }

  /** The hands open without a throw: the thing falls from `at`, and goes a little toward the crosshair on its way. */
  private setDown(item: Item, view: View, at: Vec3): void { this.release(item, at, setDownFrom(this.world, item, view, at), ZERO) }

  private release(item: Item, position: Vec3, velocity: Vec3, turning: Vec3): void {
    const { body } = item
    this.setLoose(item)
    body.setTranslation(position, true)
    body.setLinvel(velocity, true)
    body.setAngvel(turning, true)
  }

  /** Put a thing from the backpack into the world in front of the player. What a hand is still bringing there is let go where it is. */
  setFree(item: Item, view: View): void {
    const isOnItsWay = this.packing.has(item)
    const pickUp = this.packing.takeOut(item)
    // No hand has it yet: it lies on the ground.
    if (isOnItsWay && !pickUp?.from) return
    const front = item.kind === 'shovel' ? shovelCarried(view, 1, roomBelow(this.world, view)) : placeOf(item, view, holdOf(item, 'carried'), turnFor(item, view))
    this.world.setStored(item, false)
    this.setDown(item, view, pickUp ? fallsFrom(this.world, item, view) : safeRelease(this.world, item, view, front.position))
  }
}
