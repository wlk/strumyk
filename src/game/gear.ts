import { add, clamp, distance, length, scale, sub, vec3, type Vec3 } from '../core/math'
import { FILTER, type Item, type Owner, type PhysicsWorld } from '../physics/physicsWorld'
import { poseOf } from '../physics/touching'
import { addSoil, BACKPACK, EMPTY_BACKPACK, stow, takeFrom, takeSoil, without, type Backpack, type Slot, type SlotKind, type StowProblem } from '../player/backpack'
import { BLOW_LANDS } from '../player/blow'
import { FALLING_SECONDS } from '../player/digging'
import { Hands, THROW, type AimTarget, type View } from '../player/hands'
import { isPropable, propOf, type NoProp } from '../player/propping'
import { reachedTrunk } from '../player/shaking'
import type { BranchHit } from '../world/branches'
import { LUMP } from '../world/daub'
import type { Ground } from '../world/ground'
import { isHard } from '../world/kinds'
import type { Sight } from '../world/sights'
import { NO_WORKS, type MudSpot, type Works } from './mudWork'
import type { Carried } from './savedWalk'

export type Notice = StowProblem | Sight | NoProp | 'bothHands' | 'jammed' | 'wontMove' | 'roots' | 'masonry' | 'stony' | 'tooDeep' | 'tooHigh' | 'noSoil' | 'soilFull' | 'foundShovel'
/** A boot, or what is in the hand, whirls through the air. Only a boot goes through what lies below: water. */
export interface SwingEvent { readonly type: 'swing'; readonly by: 'boot' | 'hand' }
/** What happens to soil: out of the ground and onto it, onto wood or stones and off them again, and what falls off by itself. */
export type SoilAction = 'dig' | 'heap' | 'daub' | 'scrape' | 'crumble'
export type GearEvent =
  | { readonly type: 'notice'; readonly notice: Notice }
  | { readonly type: 'soil'; readonly action: SoilAction; readonly position: Vec3; readonly volume: number }
  | { readonly type: 'grab'; readonly itemId: number }
  | { readonly type: 'shakeTree'; readonly treeId: number }
  /** Wood stands where it was stood up. */
  | { readonly type: 'stood'; readonly item: Item }
  | SwingEvent
  | Strike

/** A blow with the thing in the hand, or with a boot, that landed on something. */
export interface Strike { readonly type: 'strike'; readonly target: Owner; readonly position: Vec3; readonly tool: 'rock' | 'stick' | 'boot'; readonly mass: number }

const DIG_REACH = 2.5
/** Soil that leaves the bag with one stroke, cubic metres: about what one scoop brings in. */
const LOAD = 0.03
const LEAST = 0.0008
/** No scoop brings in more than this many loads. */
const FULLEST = 1.5
/** A load lands in portions, so many seconds apart: a heap grows. Where less than `least` of the first one finds room, nothing stays. */
const POURING = { portions: 4, every: 0.055, least: 0.05 } as const
/** On wood and stones a portion has to be a small lump at least, or it does not stick. */
const portionsOf = ({ mud, load }: Pick<Pour, 'mud' | 'load'>): number => (mud ? clamp(Math.floor(load / LUMP.least), 1, POURING.portions) : POURING.portions)
const REFILL_SECONDS = 0.35
/** Letting go of the key this soon is a blow, later it is a throw. */
const TAP_SECONDS = 0.2
const SWING_REACH = { rock: 1.8, stick: 2.35 } as const
/** Speed of the hand in a blow, and the most that it can give to what it hits, m/s. */
const BLOW = { speed: 7, most: 5 } as const

/** `left`: seconds until the blade is in the ground, or until soil from it lands. `mud`: the spot is on wood or stones, or on mud that sticks to them. */
type Stroke = { readonly action: 'dig' | 'heap'; readonly spot: Vec3; readonly mud: MudSpot | null; readonly left: number }
/** Soil that has left the blade, whatever the hands do now. `left`: seconds until the next portion lands. It counts as soil in the bag until then. */
type Pour = Pick<Stroke, 'spot' | 'mud' | 'left'> & { readonly load: number; readonly landed: number }
/** A stroke that was asked for too early, and the spot that the player looked at when they pressed the key. */
type Order = { readonly action: Stroke['action']; readonly spot: Vec3 | null }

/** What the player owns and does with it: hands, backpack and shovel. */
export class Gear {
  readonly hands: Hands
  private pack: Backpack = EMPTY_BACKPACK
  private view: View = { eye: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } }
  private clock = 0
  private chargeStart: number | null = null
  private digging = false
  /** Whoever crouches does not let things fall, but lays them where they look. */
  private isLow = false
  /** Seconds until a blow lands. */
  private blow: number | null = null
  /** A blow is to follow as soon as the thing is in the hand and the arm is back from the last one. */
  private blowNext = false
  private stroke: Stroke | null = null
  private pour: Pour | null = null
  /** Comes as soon as the running stroke ends, or as soon as both hands are on the shovel. */
  private next: Order | null = null
  private refill: { readonly slot: number; readonly at: number } | null = null
  /** A tree that will be shaken as soon as the hands are on the trunk. */
  private shaken: number | null = null
  /** Slot that the thing in the hand came from. */
  private slot: number | null = null

  constructor(
    private readonly world: PhysicsWorld, private readonly ground: Ground,
    /** Why the shovel cannot be used at a spot, or null. */
    private readonly obstacle: (x: number, z: number) => Notice | null,
    private readonly emit: (event: GearEvent) => void,
    /** Twigs and branches, which are no part of the physics. */
    private readonly branchAhead: (view: View, reach: number) => BranchHit | null = () => null,
    /** What somebody built. */
    private readonly works: Works = NO_WORKS,
  ) { this.hands = new Hands(world, ({ id }) => { this.pack = without(this.pack, id) }) }

  get backpack(): Backpack { return this.pack }
  get selectedSlot(): number | null { return this.slot }
  get hasShovel(): boolean { return this.hands.item?.kind === 'shovel' }
  get hasSoil(): boolean { return this.pack.soil >= LEAST }
  /** 0..1 while a throw is being charged. */
  get charge(): number {
    return this.chargeStart === null ? 0 : Math.min(1, (this.clock - this.chargeStart) / THROW.chargeSeconds)
  }

  /** Something else can be packed while the hands hold what they have. */
  get canCollect(): boolean { return this.hands.canCollect }

  /** What to give back with `resume`. A branch that is dragged lies in the forest. */
  get carried(): Carried {
    const { state } = this.hands
    return {
      pack: { slots: this.pack.slots.map((slot) => slot && slot.items.map(({ id }) => id)), soil: this.pack.soil },
      hand: state.mode === 'holding' ? { id: state.itemId, slot: this.slot } : null,
    }
  }

  /** Go on with what was carried in an earlier walk. The things are in the world already. The hand gets its own out of the backpack. */
  resume({ pack: { slots, soil }, hand }: Carried): void {
    const packed = (ids: readonly number[]): Slot => {
      const items = ids.map((id) => this.known(id))
      for (const item of items) this.world.setStored(item, true)
      return { kind: items[0]!.kind as SlotKind, items: items.map(({ id, kind, mass }) => ({ id, kind, mass })) }
    }
    this.pack = { slots: slots.map((ids) => ids && packed(ids)), soil }
    if (!hand) return
    const item = this.known(hand.id)
    this.world.setStored(item, true)
    this.hands.take(item.id)
    this.slot = hand.slot
  }

  private known(id: number): Item {
    const item = this.world.items.get(id)
    if (!item) throw new Error(`Thing ${id} is not in the world`)
    return item
  }

  aim(): AimTarget | null { return this.hands.state.mode === 'dragging' ? null : this.hands.aim(this.view) }

  /** Ground in front of the blade, if the shovel can reach it. */
  digSpot(): Vec3 | null {
    if (!this.hasShovel) return null
    const { eye, direction } = this.view
    // The eyes of somebody who bends down to the last spot are closer to the ground.
    const hit = this.world.castRay(add(eye, this.hands.bendAt()), direction, DIG_REACH, FILTER.solid)
    return hit?.owner.type === 'ground' && distance(hit.point, eye) < DIG_REACH ? hit.point : null
  }

  /** Where a stroke of the shovel would meet wood, stones or mud on them before it gets to the ground. */
  mudSpot(action: Stroke['action']): MudSpot | null {
    if (!this.hasShovel) return null
    const { eye, direction } = this.view
    const spot = this.works.sticksAt(add(eye, this.hands.bendAt()), direction, DIG_REACH)
    return spot && (action === 'heap' || spot.lump !== null) ? spot : null
  }

  /** What the hands hold is a stick or a branch, and nothing else keeps them busy. */
  get canStandUp(): boolean { return this.hands.item !== null && this.hands.canRaise && isPropable(this.hands.item) }

  /** Stand the wood in the hands up where the player looks: a stick in the soil, a branch against something. */
  standUp(): void {
    const { item } = this.hands
    if (!item || !this.canStandUp) return
    const to = propOf(this.world, item, poseOf(item), this.view, (x, z) => this.ground.heightAt(x, z))
    if (typeof to === 'string') return this.emit({ type: 'notice', notice: to })
    const { slot } = this
    this.dropPlans()
    this.slot = null
    this.hands.raise(to)
    if (slot !== null && this.pack.slots[slot]) this.refill = { slot, at: this.clock + REFILL_SECONDS }
  }

  /** The action key goes down: pick up, collect, shake, or grab a branch, which comes along until `useEnd`. */
  use(): void {
    const target = this.aim()
    if (target?.type === 'tree') {
      if (this.hands.shaking) return
      this.hands.startShake(target.point)
      this.shaken = target.id
    } else if (target?.type === 'item') this.grab(target.id, target.point)
  }

  /** The action key is let go, and with it a branch. What can be carried stays in the hand. */
  useEnd(): void { if (this.hands.state.mode === 'dragging') this.putDown() }

  private grab(id: number, point: Vec3): void {
    const item = this.world.items.get(id)
    if (!item) return
    if (this.hands.item) {
      const isLong = item.kind === 'branch' || item.kind === 'log'
      if (!isLong && !this.canCollect) { this.emit({ type: 'notice', notice: 'bothHands' }); return }
      if (!this.stow(item)) return
      this.hands.collect(item)
    } else {
      // A branch comes along at once, a stick only when the hand has closed around it.
      if (item.kind === 'branch' || item.kind === 'log') this.works.loosen(item)
      this.hands.take(id, point)
      this.slot = null
    }
    if (item.kind === 'shovel') this.emit({ type: 'notice', notice: 'foundShovel' })
    this.emit({ type: 'grab', itemId: id })
  }

  /** Finds room in the backpack. The hands bring the thing there. */
  private stow(item: Item, preferred: number | null = null): boolean {
    const result = stow(this.pack, { id: item.id, kind: item.kind, mass: item.mass }, preferred)
    if (!result.stowed) {
      this.emit({ type: 'notice', notice: result.reason })
      return false
    }
    this.pack = result.pack
    return true
  }

  /** Put the thing in the hand into the backpack. */
  stowHeld(): boolean {
    const { item, state } = this.hands
    if (!item || state.mode !== 'holding') return false
    if (!this.stow(item, this.slot)) return false
    this.hands.putAway()
    this.slot = this.refill = null
    this.dropPlans()
    return true
  }

  /** Swap the hand for the last thing in a slot. The same slot again puts it away. */
  selectSlot(index: number): void {
    const same = this.slot === index && this.hands.item !== null
    if (!same && !this.pack.slots[index]) return
    if (this.hands.state.mode === 'dragging') this.putDown()
    if (this.hands.item && !this.stowHeld()) return
    if (!same) this.takeOut(index)
  }

  /** The last thing of a slot. From here on it is no longer in the backpack. */
  private lastOf(index: number): Item | null {
    const { pack, id } = takeFrom(this.pack, index)
    const item = id === null ? undefined : this.world.items.get(id)
    if (!item) return null
    this.pack = pack
    return item
  }

  private takeOut(index: number): void {
    const item = this.lastOf(index)
    if (!item) return
    this.hands.take(item.id)
    this.slot = index
  }

  /** Take the last thing out of a slot and lay it down, whatever the hands hold. */
  dropFrom(index: number): void {
    const item = this.lastOf(index)
    if (item) this.hands.setFree(item, this.view)
  }

  /** Another player took the thing a moment earlier: it is neither in these hands nor in this backpack. */
  forget(id: number): void {
    if (this.hands.item?.id === id) {
      this.slot = this.refill = null
      this.dropPlans()
    }
    this.hands.forget(id)
    this.pack = without(this.pack, id)
  }

  /** Nothing in the hands, and nothing on its way from the backpack. */
  get isEmptyHanded(): boolean { return !this.hands.item && !this.refill }

  /** Left button or F: dig with the shovel, otherwise get ready to throw. */
  primaryStart(): void {
    if (this.hasShovel) {
      this.digging = true
      this.beginStroke('dig')
    } else if (this.hands.state.mode === 'holding') this.chargeStart = this.clock
  }

  primaryEnd(carried: Vec3): void {
    this.digging = false
    if (this.chargeStart === null) return
    const { charge, slot } = this
    const tapped = this.clock - this.chargeStart < TAP_SECONDS
    this.chargeStart = null
    if (tapped) { this.beginSwing(); return }
    this.hands.throwHeld(this.view, charge, carried)
    this.slot = null
    if (slot !== null && this.pack.slots[slot]) this.refill = { slot, at: this.clock + REFILL_SECONDS }
  }

  private beginSwing(): void {
    if (!this.hands.item || !isHard(this.hands.item.kind)) return
    this.blowNext = !this.hands.isReady || this.hands.isSwinging
    if (this.blowNext) return
    this.hands.startSwing()
    this.blow = BLOW_LANDS
    this.emit({ type: 'swing', by: 'hand' })
  }

  /** What the thing in the hand comes down on. */
  private land(): void {
    const { item } = this.hands
    if (!item || !isHard(item.kind)) return
    const reach = SWING_REACH[item.kind]
    const { eye, direction } = this.view
    const hit = this.world.castRay(eye, direction, reach)
    const branch = this.branchAhead(this.view, hit?.distance ?? reach)
    if (!hit && !branch) return
    const target: Owner = branch ? { type: 'tree', id: branch.treeId } : hit!.owner
    const position = branch?.point ?? hit!.point
    if (target.type === 'item') this.knockAway(target.id, position, item.mass)
    this.emit({ type: 'strike', target, position, tool: item.kind, mass: item.mass })
  }

  private knockAway(id: number, at: Vec3, mass: number): void {
    const other = this.world.items.get(id)
    if (!other?.body.isDynamic()) return
    other.body.applyImpulseAtPoint(scale(this.view.direction, Math.min(mass * BLOW.speed, other.mass * BLOW.most)), at, true)
  }

  /** Keys were lost, for example behind a menu: stop what a held key was doing. The hand keeps what it carries, but not a branch. */
  cancel(): void {
    this.forgetKeys()
    this.useEnd()
  }

  private forgetKeys(): void {
    this.digging = this.blowNext = false
    this.next = this.chargeStart = this.blow = null
  }

  /** Right button or G: heap soil with the shovel, otherwise put down. */
  secondary(): void {
    if (this.hasShovel) this.beginStroke('heap')
    else this.putDown()
  }

  putDown(): void {
    this.slot = this.refill = null
    this.dropPlans()
    this.hands.drop(this.view, this.isLow)
  }

  /** What the thing in the hand was meant for is over when the thing is gone. */
  private dropPlans(): void {
    this.forgetKeys()
    this.stroke = null
  }

  /** The body has moved since somebody asked for a stroke, and the crosshair with it: it still goes to where they looked, but not behind their back. */
  private spotFor(asked: Vec3 | null): Vec3 | null {
    if (!asked) return this.digSpot()
    const { eye, direction } = this.view
    const way = sub(asked, eye)
    if (length(way) > DIG_REACH || way.x * direction.x + way.z * direction.z < 0) return this.digSpot()
    return vec3(asked.x, this.ground.heightAt(asked.x, asked.z), asked.z)
  }

  private beginStroke(action: Stroke['action'], asked: Vec3 | null = null): void {
    if (!this.hands.canDig) {
      // Digging goes on by itself as long as the key is held.
      if (action === 'heap' || !this.hands.isStroking) this.next = { action, spot: this.digSpot() }
      return
    }
    this.next = null
    const mud = this.mudSpot(action)
    const spot = mud?.point ?? this.spotFor(asked)
    if (!spot) return
    const problem = (mud ? null : this.obstacle(spot.x, spot.z))
      ?? (action === 'heap' && !this.hasSoil ? 'noSoil' : null)
      ?? (action === 'dig' && this.pack.soil > BACKPACK.maxSoil - LOAD * FULLEST ? 'soilFull' : null)
    if (problem) {
      this.emit({ type: 'notice', notice: problem })
      this.digging = false
      return
    }
    this.stroke = { action, spot, mud, left: this.hands.startStroke(action, spot) }
    if (action === 'heap') this.hands.fillBlade(this.load / LOAD)
  }

  /** What the next stroke takes out of the bag. */
  private get load(): number { return Math.min(this.pack.soil, LOAD) }

  /** `isLow`: the player crouches. */
  step(view: View, dt: number, isLow = false): void {
    this.clock += dt
    this.view = view
    this.isLow = isLow
    this.hands.step(view, dt, this.charge)
    // Something too far away was given up, wood was torn out of the hands, or a throw has begun.
    if (!this.hands.item) { this.blowNext = false; this.next = this.stroke = this.chargeStart = null }
    if (this.blowNext) this.beginSwing()
    if (this.blow !== null) {
      this.blow -= dt
      if (this.blow <= 0) {
        this.blow = null
        this.land()
      }
    }
    if (this.pour) this.pourOn(this.pour, dt)
    if (this.stroke) {
      const stroke = { ...this.stroke, left: this.stroke.left - dt }
      const isDone = stroke.left <= (stroke.action === 'heap' ? FALLING_SECONDS : 0)
      this.stroke = isDone ? null : stroke
      if (isDone) this.finishStroke(stroke)
    } else if (this.hasShovel && this.hands.canDig && (this.next || this.digging)) this.beginStroke(this.next?.action ?? 'dig', this.next?.spot)
    this.feelShaking()
    const stood = this.hands.takeStood()
    if (stood) this.emit({ type: 'stood', item: stood })
    if (this.refill && this.clock >= this.refill.at && !this.hands.isThrowing) {
      const { slot } = this.refill
      this.refill = null
      if (this.hands.state.mode === 'empty') this.takeOut(slot)
    }
  }

  /** The tree feels it when the hands are there, and not at all if they let go before. */
  private feelShaking(): void {
    const { shaking } = this.hands
    if (this.shaken === null || (shaking && reachedTrunk(shaking) < 1)) return
    if (shaking) this.emit({ type: 'shakeTree', treeId: this.shaken })
    this.shaken = null
  }

  /** The blade is in the ground, or soil begins to slide off it. */
  private finishStroke({ action, spot, mud, left }: Stroke): void {
    if (!this.hasShovel || distance(spot, this.view.eye) > DIG_REACH + 1) return
    if (action === 'heap') { this.pour = { spot, mud, left, load: this.load, landed: 0 }; return }
    const volume = mud ? this.works.take(mud, LOAD) : this.ground.dig(spot.x, spot.z)
    this.pack = addSoil(this.pack, volume).pack
    this.hands.fillBlade(volume / LOAD)
    if (volume >= LEAST) this.emit({ type: 'soil', action: mud ? 'scrape' : 'dig', position: spot, volume })
    else if (!mud) {
      this.emit({ type: 'notice', notice: 'tooDeep' })
      this.digging = false
    }
  }

  /** Soil falls onto the ground, or onto wood and stones. */
  private pourOn(pour: Pour, dt: number): void {
    const { spot, mud, load, landed } = pour
    const left = pour.left - dt
    this.pour = { ...pour, left }
    if (left > 0) return
    const portions = portionsOf(pour)
    const { pack, volume } = takeSoil(this.pack, load / portions)
    const placed = mud ? (this.works.put(mud, volume) ? volume : 0) : this.ground.heap(spot.x, spot.z, volume)
    this.pack = addSoil(pack, volume - placed).pack
    const stays = placed > volume * POURING.least
    if (landed === 0) this.emit(stays ? { type: 'soil', action: mud ? 'daub' : 'heap', position: spot, volume: load } : { type: 'notice', notice: 'tooHigh' })
    this.pour = stays && landed + 1 < portions ? { ...pour, left: left + POURING.every, landed: landed + 1 } : null
  }
}
