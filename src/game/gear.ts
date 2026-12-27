import { length, scale, sub, type Vec3 } from '../core/math'
import { FILTER, type Item, type Owner, type PhysicsWorld } from '../physics/physicsWorld'
import { addSoil, BACKPACK, EMPTY_BACKPACK, stow, takeFrom, takeSoil, without, type Backpack, type Slot, type SlotKind, type StowProblem } from '../player/backpack'
import { Hands, STROKE_SECONDS, SWING_SECONDS, THROW, type AimTarget, type View } from '../player/hands'
import type { BranchHit } from '../world/branches'
import type { Ground } from '../world/ground'
import type { Sight } from '../world/sights'
import type { Carried } from './savedWalk'

export type Notice = StowProblem | Sight | 'roots' | 'masonry' | 'thicket' | 'tooDeep' | 'tooHigh' | 'noSoil' | 'soilFull' | 'foundShovel'
export type GearEvent =
  | { readonly type: 'notice'; readonly notice: Notice }
  | { readonly type: 'soil'; readonly action: 'dig' | 'heap'; readonly position: Vec3; readonly volume: number }
  | { readonly type: 'grab'; readonly itemId: number }
  | { readonly type: 'shakeTree'; readonly treeId: number }
  | { readonly type: 'swing' }
  | Strike

/** A blow with the thing in the hand, or with a boot, that landed on something. */
export interface Strike { readonly type: 'strike'; readonly target: Owner; readonly position: Vec3; readonly tool: 'rock' | 'stick' | 'boot'; readonly mass: number }

const DIG_REACH = 2.8
/** Soil that leaves the bag with one stroke, cubic metres: about what one scoop brings in. */
const LOAD = 0.017
const LEAST = 0.0008
/** The blade reaches the ground in the middle of the stroke. */
const BITE = STROKE_SECONDS * 0.5
const REFILL_SECONDS = 0.35
/** Letting go of the key this soon is a blow, later it is a throw. */
const TAP_SECONDS = 0.2
const SWING_REACH = { rock: 1.8, stick: 2.35 } as const
/** Speed of the hand in a blow, and the most that it can give to what it hits, m/s. */
const BLOW = { speed: 7, most: 5 } as const

type Stroke = { readonly action: 'dig' | 'heap'; readonly spot: Vec3; readonly left: number }

/** What the player owns and does with it: hands, backpack and shovel. */
export class Gear {
  readonly hands: Hands
  private pack: Backpack = EMPTY_BACKPACK
  private view: View = { eye: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } }
  private clock = 0
  private chargeStart: number | null = null
  private digging = false
  /** Seconds until a blow lands. */
  private blow: number | null = null
  private stroke: Stroke | null = null
  /** Soil is to be heaped up as soon as the running stroke ends. */
  private heapNext = false
  private refill: { readonly slot: number; readonly at: number } | null = null
  /** Slot that the thing in the hand came from. */
  private slot: number | null = null

  constructor(
    private readonly world: PhysicsWorld, private readonly ground: Ground,
    /** Why the shovel cannot be used at a spot, or null. */
    private readonly obstacle: (x: number, z: number) => Notice | null,
    private readonly emit: (event: GearEvent) => void,
    /** Twigs and branches, which are no part of the physics. */
    private readonly branchAhead: (view: View, reach: number) => BranchHit | null = () => null,
  ) { this.hands = new Hands(world) }

  get backpack(): Backpack { return this.pack }
  get selectedSlot(): number | null { return this.slot }
  get hasShovel(): boolean { return this.hands.item?.kind === 'shovel' }
  get hasSoil(): boolean { return this.pack.soil >= LEAST }
  /** 0..1 while a throw is being charged. */
  get charge(): number {
    return this.chargeStart === null ? 0 : Math.min(1, (this.clock - this.chargeStart) / THROW.chargeSeconds)
  }

  /** What to give back with `resume`. A branch that is dragged lies in the forest. */
  get carried(): Carried {
    const { state } = this.hands
    return {
      pack: { slots: this.pack.slots.map((slot) => slot && slot.items.map(({ id }) => id)), soil: this.pack.soil },
      hand: state.mode === 'holding' ? { id: state.itemId, slot: this.slot } : null,
    }
  }

  /** Go on with what was carried in an earlier walk. The things are in the world already. */
  resume({ pack: { slots, soil }, hand }: Carried): void {
    const packed = (ids: readonly number[]): Slot => {
      const items = ids.map((id) => this.known(id))
      for (const item of items) this.world.setStored(item, true)
      return { kind: items[0]!.kind as SlotKind, items: items.map(({ id, kind, mass }) => ({ id, kind, mass })) }
    }
    this.pack = { slots: slots.map((ids) => ids && packed(ids)), soil }
    if (!hand) return
    this.hands.take(this.known(hand.id).id)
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
    const hit = this.world.castRay(this.view.eye, this.view.direction, DIG_REACH, FILTER.solid)
    return hit?.owner.type === 'ground' ? hit.point : null
  }

  /** The action key goes down: pick up, collect, shake, or grab a branch, which comes along until `useEnd`. */
  use(): void {
    const target = this.aim()
    if (target?.type === 'tree') {
      this.hands.startShake(target.point)
      this.emit({ type: 'shakeTree', treeId: target.id })
    } else if (target?.type === 'item') this.grab(target.id, target.point)
  }

  /** The action key is let go, and with it a branch. What can be carried stays in the hand. */
  useEnd(): void { if (this.hands.state.mode === 'dragging') this.putDown() }

  private grab(id: number, point: Vec3): void {
    const item = this.world.items.get(id)
    if (!item) return
    if (this.hands.item) {
      if (!this.collect(item)) return
    } else {
      this.hands.take(id, point)
      this.slot = null
    }
    if (item.kind === 'shovel') this.emit({ type: 'notice', notice: 'foundShovel' })
    this.emit({ type: 'grab', itemId: id })
  }

  private collect(item: Item, preferred: number | null = null): boolean {
    const result = stow(this.pack, { id: item.id, kind: item.kind, mass: item.mass }, preferred)
    if (!result.stowed) {
      this.emit({ type: 'notice', notice: result.reason })
      return false
    }
    this.pack = result.pack
    this.world.setStored(item, true)
    return true
  }

  /** Put the thing in the hand into the backpack. */
  stowHeld(): boolean {
    const { item, state } = this.hands
    if (!item || state.mode !== 'holding') return false
    if (!this.collect(item, this.slot)) return false
    this.hands.putAway()
    this.slot = this.refill = null
    this.cancel()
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

  private takeOut(index: number): void {
    const { pack, id } = takeFrom(this.pack, index)
    const item = id === null ? undefined : this.world.items.get(id)
    if (!item) return
    this.pack = pack
    this.world.setStored(item, false)
    this.hands.take(item.id)
    this.slot = index
  }

  /** Take the last thing out of a slot and lay it down, whatever the hands hold. */
  dropFrom(index: number): void {
    const { pack, id } = takeFrom(this.pack, index)
    const item = id === null ? undefined : this.world.items.get(id)
    if (!item) return
    this.pack = pack
    this.world.setStored(item, false)
    this.hands.setFree(item, this.view)
  }

  /** Another player took the thing a moment earlier: it is neither in these hands nor in this backpack. */
  forget(id: number): void {
    if (this.hands.item?.id === id) {
      this.hands.forget()
      this.slot = this.refill = null
      this.cancel()
    }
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
    if (this.hands.isSwinging) return
    this.hands.startSwing()
    this.blow = SWING_SECONDS / 2
    this.emit({ type: 'swing' })
  }

  /** What the thing in the hand comes down on. */
  private land(): void {
    const { item } = this.hands
    if (item?.kind !== 'rock' && item?.kind !== 'stick') return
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
    this.digging = this.heapNext = false
    this.chargeStart = this.blow = null
    if (this.hands.state.mode === 'dragging') this.hands.drop(this.view)
  }

  /** Right button or G: heap soil with the shovel, otherwise put down. */
  secondary(): void {
    if (this.hasShovel) this.beginStroke('heap')
    else this.putDown()
  }

  putDown(): void {
    this.slot = this.refill = null
    this.cancel()
    this.hands.drop(this.view)
  }

  private beginStroke(action: Stroke['action']): void {
    if (this.hands.isStroking) {
      this.heapNext ||= action === 'heap'
      return
    }
    this.heapNext = false
    const spot = this.digSpot()
    if (!spot) return
    const problem = this.obstacle(spot.x, spot.z)
      ?? (action === 'heap' && !this.hasSoil ? 'noSoil' : null)
      ?? (action === 'dig' && this.pack.soil > BACKPACK.maxSoil - LOAD * 1.3 ? 'soilFull' : null)
    if (problem) {
      this.emit({ type: 'notice', notice: problem })
      this.digging = false
      return
    }
    this.hands.startStroke()
    this.stroke = { action, spot, left: BITE }
  }

  step(view: View, dt: number): void {
    this.clock += dt
    this.view = view
    this.hands.step(view, dt)
    if (this.blow !== null) {
      this.blow -= dt
      if (this.blow <= 0) {
        this.blow = null
        this.land()
      }
    }
    if (this.stroke) {
      const left = this.stroke.left - dt
      if (left <= 0) this.finishStroke(this.stroke)
      this.stroke = left <= 0 ? null : { ...this.stroke, left }
    } else if (this.hasShovel && !this.hands.isStroking && (this.heapNext || this.digging)) this.beginStroke(this.heapNext ? 'heap' : 'dig')
    if (this.refill && this.clock >= this.refill.at) {
      const { slot } = this.refill
      this.refill = null
      if (this.hands.state.mode === 'empty') this.takeOut(slot)
    }
  }

  private finishStroke({ action, spot }: Stroke): void {
    if (!this.hasShovel || length(sub(spot, this.view.eye)) > DIG_REACH + 1) return
    const volume = action === 'dig' ? this.scoop(spot) : this.unload(spot)
    if (volume < LEAST) {
      this.emit({ type: 'notice', notice: action === 'dig' ? 'tooDeep' : 'tooHigh' })
      this.digging = false
    } else this.emit({ type: 'soil', action, position: spot, volume })
  }

  private scoop(spot: Vec3): number {
    const volume = this.ground.dig(spot.x, spot.z)
    this.pack = addSoil(this.pack, volume).pack
    return volume
  }

  private unload(spot: Vec3): number {
    const { pack, volume } = takeSoil(this.pack, LOAD)
    const placed = this.ground.heap(spot.x, spot.z, volume)
    this.pack = addSoil(pack, volume - placed).pack
    return placed
  }
}
