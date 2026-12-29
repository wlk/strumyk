import { length, lerp3, quatMix, sub, vec3, type Quat, type Vec3 } from '../../core/math'
import { NEARBY, type Item } from '../../physics/physicsWorld'
import { countOfThings, isSpareStone } from '../../world/thingNumbers'
import type { LyingThing } from '../savedWalk'
import type { Simulation } from '../simulation'
import { SpareStones } from '../systems/spareStones'
import type { WalkerPose } from '../walkerPose'
import { applyOp, renumbered, UNTOUCHED, withoutPlayer, type Ledger, type ThingOp } from './ledger'
import type { ThingState } from './messages'

/** A thing that nobody looks after is taken on by the player who sees it move this far, metres. */
export const CLAIM_AFTER = 0.1
/** One claim per thing is enough until the answer is back, seconds. */
const CLAIM_AGAIN = 1
/** Moves smaller than this are not worth telling: metres, and parts of a turn. */
const WORTH_TELLING = 0.002
/** A thing that has not moved for this long is at rest, seconds. */
const STILL = 0.4
/** Without word about a thing for this long it is on its own again, seconds. */
const QUIET = 0.5
/** A thing that is this far from where its owner has it jumps there, metres. Closer, it is pulled there bit by bit. */
const JUMP = 1
const PULL = 0.35
/** Most things in one message. The others follow in the next one. */
export const MOST_AT_ONCE = 80
/** Branches and trunks are pulled along the ground; everything else is carried. */
const isPulled = ({ kind }: Item): boolean => kind === 'branch' || kind === 'log'

interface Sent { readonly position: Vec3; readonly rotation: Quat; readonly movedAt: number; readonly resting: boolean; readonly isFixed: boolean }
type Place = 'hand' | 'pack' | 'world'

const NOTHING: ReadonlySet<number> = new Set()
const without = (ids: ReadonlySet<number>, id: number): ReadonlySet<number> => new Set([...ids].filter((other) => other !== id))
const STILL_THERE = vec3(0, 0, 0)
/** In place of a player: a stone comes into being by the word of whoever looks after it when its turn comes. */
export const WHOEVER = -1
/** Things from a backpack that is gone lie this high above where its owner stood, and this far above each other, metres. */
const UNPACKED = { above: 0.4, apart: 0.25 } as const

const lying = (id: number, position: Vec3, rotation: Quat, resting = false, fixed = false): ThingState =>
  ({ id, position, rotation, velocity: STILL_THERE, spin: STILL_THERE, resting, fixed })

const turned = (a: Quat, b: Quat): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) + Math.abs(a.w - b.w)

/**
 * The loose things of a shared forest: who has which, and where they are. The player who moved a thing last tells the
 * others where it goes, and they follow.
 */
export class SharedThings {
  private book: Ledger = new Map()
  private mine = new Set<number>()
  /** The last word about things, also about those that are too far away to exist here yet. */
  private readonly told = new Map<number, ThingState>()
  private readonly sent = new Map<number, Sent>()
  /** Where things that nobody looks after were when they began to move. */
  private readonly woke = new Map<number, Vec3>()
  private readonly claimed = new Map<number, number>()
  /** When word about a moving thing came last. */
  private readonly fresh = new Map<number, number>()
  /** Things that are to be put right as soon as they exist here. */
  private readonly awaited = new Set<number>()
  /** Stones of others that are paid for and about to come into being here, each with the player by whose word: see `newStones`. */
  private readonly paid = new Map<number, number>()
  /** What the others have been told about: in these hands, or on its way there or into the backpack, and in the backpack. */
  private inHands: ReadonlySet<number> = NOTHING
  private inPack: ReadonlySet<number> = NOTHING
  private bodies = 0
  private turn = 0

  constructor(private readonly sim: Simulation, private me: number) {
    // What an earlier walk moved lies elsewhere than in an untouched forest. It is in the book from the beginning, for whoever comes later.
    this.book = new Map(sim.movedBefore.map((id) => [id, UNTOUCHED]))
  }

  get ledger(): Ledger { return this.book }

  private get packedIds(): readonly number[] { return this.sim.gear.backpack.slots.flatMap((slot) => slot?.items.map(({ id }) => id) ?? []) }
  /** All that these hands have. Something on its way into the backpack is still there for everybody to see. */
  private held(): ReadonlySet<number> {
    const { carrying, pulling } = this.sim.hands
    return new Set([...carrying, ...(pulling ? [pulling] : [])].map(({ id }) => id))
  }
  /** What nobody sees: in the backpack, also if a hand is about to take it out. */
  private packed(held: ReadonlySet<number>): ReadonlySet<number> { return new Set([...this.packedIds, ...this.sim.hands.things.map(({ id }) => id)].filter((id) => !held.has(id))) }
  private has(id: number): boolean { return this.sim.hands.things.some((item) => item.id === id) || this.packedIds.includes(id) }
  /** Other players can name any number: only the loose things of this forest, its shovel and the spare stones are in the book. */
  private isThing(id: number): boolean { return Number.isInteger(id) && id >= 0 && id < countOfThings(this.sim.layout) }
  /** A stone that does not exist here, or not yet. */
  private isNew(id: number): boolean { return isSpareStone(this.sim.layout, id) && !this.sim.physics.items.has(id) }
  /** A stone of an earlier walk that lies so far away that this player has yet to come near it. */
  private isWaiting(id: number): boolean { return this.isNew(id) && this.sim.waiting.some((stone) => stone.id === id) }
  /** Nobody leaves a stone behind that does not exist and that nobody has paid for, or anybody could bring all of them at once. */
  private isKnown(id: number): boolean { return !this.isNew(id) || this.paid.has(id) || this.isWaiting(id) }
  /** A thing that exists here. A stone that another player has asked for comes into being where they say it is. */
  private find(id: number): Item | null {
    const [item, state] = [this.sim.physics.items.get(id), this.told.get(id)]
    if (item || !state || !(this.paid.delete(id) || this.isWaiting(id))) return item ?? null
    return this.sim.get(SpareStones).appear(id, state)
  }

  /** What the player did with hands and backpack since the last call. */
  ownOps(): readonly ThingOp[] {
    const hands = this.held()
    const pack = this.packed(hands)
    const where = (id: number, inHands: ReadonlySet<number>, inPack: ReadonlySet<number>): Place => (inHands.has(id) ? 'hand' : inPack.has(id) ? 'pack' : 'world')
    const ops = [...new Set([...this.inHands, ...this.inPack, ...hands, ...pack])].flatMap((id): readonly ThingOp[] => {
      const [was, is] = [where(id, this.inHands, this.inPack), where(id, hands, pack)]
      if (was === is) return []
      if (is === 'pack') return [{ type: 'stow', id }]
      if (was === 'pack') return [{ type: 'unstow', id, toHand: is === 'hand' }]
      return [{ type: is === 'hand' ? 'hold' : 'free', id }]
    })
    this.inHands = hands
    this.inPack = pack
    return ops
  }

  /**
   * Somebody did something with a thing, in the order in which all players hear it. For what others do this only goes into
   * the book: `settle` follows when they are seen doing it.
   */
  apply(by: number, op: ThingOp): void {
    if (!this.isThing(op.id)) return
    const { ledger, accepted } = applyOp(this.book, by, op)
    this.book = ledger
    // From here on this player says where it is: what others said before is old.
    if (accepted && by === this.me) this.told.delete(op.id)
    if ((ledger.get(op.id)?.owner ?? null) === this.me) this.mine.add(op.id)
    else {
      this.mine.delete(op.id)
      this.sent.delete(op.id)
    }
    if (by !== this.me) return this.reserve(op.id)
    if (op.type === 'claim') this.claimed.delete(op.id)
    if (accepted) return
    // Somebody else was faster: it never was in these hands.
    this.sim.gear.forget(op.id)
    this.inHands = without(this.inHands, op.id)
    this.inPack = without(this.inPack, op.id)
    this.settle(op.id)
  }

  /** Another player has it now, though it still lies there: nobody else can take it any more. */
  private reserve(id: number): void {
    const { physics } = this.sim
    const [item, holder] = [physics.items.get(id), this.book.get(id)?.holder ?? null]
    if (item && holder !== null && !physics.isTaken(id) && !this.has(id)) physics.setTaken(item, 'pulled', holder)
  }

  /** Bring a thing in line with the book: in the world, in the hands of another player or in their backpack. */
  settle(id: number): void {
    const { physics, companions } = this.sim
    if (!this.isThing(id)) return
    // What this player has is as the player left it, until the others have had their say.
    if (this.has(id)) return
    const item = this.find(id)
    if (!item) {
      this.awaited.add(id)
      return
    }
    this.awaited.delete(id)
    const { holder, packedBy } = this.book.get(id) ?? UNTOUCHED
    if (packedBy !== null) {
      physics.setTaken(item, null)
      physics.setStored(item, true)
      this.told.delete(id)
      return
    }
    if (!item.body.isEnabled()) {
      physics.setStored(item, false)
      // Out of a backpack it comes from behind the back of its owner, and not from where it lay before.
      const hand = holder === null ? null : companions.get(holder)?.firstWith(id)
      if (hand) {
        item.body.setTranslation(hand.position, false)
        item.body.setRotation(hand.rotation, false)
      }
    }
    physics.setTaken(item, holder === null ? null : isPulled(item) ? 'pulled' : 'carried', holder ?? 0)
    // What is carried is where the hands are: where it lay before says nothing about where it will be let go.
    if (physics.isCarried(id)) {
      this.told.delete(id)
      return
    }
    const state = this.told.get(id)
    if (state) this.place(item, state, true)
  }

  /** Things that came into being since the last look, because the player walked toward them. */
  private meetNew(): void {
    const { items } = this.sim.physics
    if (items.size === this.bodies) return
    this.bodies = items.size
    for (const id of [...this.awaited]) if (items.has(id)) this.settle(id)
  }

  private stateOf({ id, body }: Item, resting: boolean): ThingState {
    return { id, position: body.translation(), rotation: body.rotation(), velocity: body.linvel(), spin: body.angvel(), resting, fixed: body.isFixed() }
  }

  private isFar(x: number): boolean { return Math.abs(x - this.sim.player.feet.x) >= NEARBY }

  /** `exactly` for a thing that is found, not followed: it has to be there, not on its way. */
  private place(item: Item, state: ThingState, exactly = false): void {
    const { body } = item
    const { physics, physics: { led } } = this.sim
    const isFar = this.isFar(state.position.x)
    physics.setFast(item, state.fixed)
    if (state.fixed || state.resting || isFar) {
      this.fresh.delete(item.id)
      led.delete(item.id)
      // Far away there is no ground yet that could hold it: it falls on when this player comes near.
      physics.layStill(item, state.position, state.rotation, isFar && !state.resting && !state.fixed)
      return
    }
    const here = body.translation()
    const jump = exactly || length(sub(state.position, here)) > JUMP
    body.setTranslation(jump ? state.position : lerp3(here, state.position, PULL), true)
    body.setRotation(jump ? state.rotation : quatMix(body.rotation(), state.rotation, PULL), true)
    body.setLinvel(state.velocity, true)
    body.setAngvel(state.spin, true)
    this.fresh.set(item.id, this.sim.time)
    led.add(item.id)
  }

  /**
   * Stones that would come into being here by the word of this player, and that nobody has paid for yet: what others do happens a moment
   * later, in a hidden tab much later, and until then the same stones are told about again and again. `isLate`: this player does not know yet
   * who looks after what, so everything counts.
   */
  newStones(from: number, states: readonly ThingState[], isLate: boolean): readonly number[] {
    return states.map(({ id }) => id).filter((id) => this.isNew(id) && !this.paid.has(id) && (isLate || this.book.get(id)?.owner === from))
  }

  pay(stones: readonly number[], by: number): void { for (const id of stones) this.paid.set(id, by) }

  /**
   * Only the one who looks after a thing is heard. A stone that is not here yet comes into being by the word that was paid for, also if
   * somebody else has taken it in the meantime.
   */
  private isHeard(from: number, id: number): boolean {
    const isTheirs = this.book.get(id)?.owner === from
    return this.isNew(id) ? this.paid.has(id) && (isTheirs || this.paid.get(id) === from) : isTheirs
  }

  /** Another player tells where their things are. */
  follow(from: number, states: readonly ThingState[]): void {
    for (const state of states) {
      if (!this.isHeard(from, state.id)) continue
      this.told.set(state.id, state)
      this.woke.delete(state.id)
      const item = this.find(state.id)
      if (!item) this.awaited.add(state.id)
      else if (!this.has(state.id) && item.body.isEnabled() && !this.sim.physics.isCarried(state.id)) this.place(item, state)
    }
  }

  /** Things that began to move where this player is, and that nobody else looks after: this player does from now on. */
  claims(): readonly ThingOp[] {
    const { physics, time } = this.sim
    const ops: ThingOp[] = []
    for (const item of physics.nearby) {
      const { id, body } = item
      if (this.mine.has(id) || !body.isEnabled() || !body.isDynamic()) continue
      if (body.isSleeping() || physics.isTaken(id) || physics.led.has(id)) {
        this.woke.delete(id)
        continue
      }
      const at = body.translation()
      const from = this.woke.get(id)
      if (!from) this.woke.set(id, at)
      else if (length(sub(at, from)) > CLAIM_AFTER && time - (this.claimed.get(id) ?? -Infinity) > CLAIM_AGAIN) ops.push(this.claim(id))
    }
    return ops
  }

  /** The player hit or kicked a thing: from now on it goes where it goes here. */
  claim(id: number): ThingOp {
    this.claimed.set(id, this.sim.time)
    this.woke.delete(id)
    return { type: 'claim', id }
  }

  /** May this player look after a thing? Not while somebody else has it. */
  canClaim(id: number): boolean {
    const { holder, packedBy } = this.book.get(id) ?? UNTOUCHED
    return !this.mine.has(id) && packedBy === null && (holder === null || holder === this.me)
  }

  /** Where the things are that this player looks after, as far as that is news. */
  ownStates(): readonly ThingState[] {
    const { physics, time } = this.sim
    // What was hit or kicked just now flies already, before the others have agreed to who looks after it.
    const ids = [...new Set([...this.mine, ...this.claimed.keys()])]
    const out: ThingState[] = []
    const carried = new Set(this.sim.hands.carrying.map(({ id }) => id))
    let looked = 0
    for (; looked < ids.length && out.length < MOST_AT_ONCE; looked++) {
      const id = ids[(this.turn + looked) % ids.length]!
      const item = physics.items.get(id)
      const before = this.sent.get(id)
      // What is in the hand travels with the player, and what is far away is left to those who are near.
      if (!item || !item.body.isEnabled() || carried.has(id) || this.isFar(item.body.translation().x)) {
        this.sent.delete(id)
        continue
      }
      const [position, rotation] = [item.body.translation(), item.body.rotation()]
      const isFixed = item.body.isFixed()
      const moved = !before || before.isFixed !== isFixed || length(sub(position, before.position)) > WORTH_TELLING || turned(rotation, before.rotation) > WORTH_TELLING
      if (moved) {
        out.push(this.stateOf(item, false))
        this.sent.set(id, { position, rotation, movedAt: time, resting: false, isFixed })
      } else if (!before.resting && time - before.movedAt > STILL) {
        out.push(this.stateOf(item, true))
        this.sent.set(id, { ...before, resting: true })
      }
    }
    this.turn = ids.length > 0 ? (this.turn + looked) % ids.length : 0
    return out
  }

  /** Once per step: things that nobody tells about any more are on their own again. */
  step(): void {
    this.meetNew()
    const { time, physics } = this.sim
    for (const [id, at] of this.fresh) {
      if (time - at <= QUIET) continue
      this.fresh.delete(id)
      physics.led.delete(id)
    }
  }

  /**
   * A player left: what they held falls from where they held it, and what was in their backpack lies where they stood.
   * `last` is the last that all heard of them, so things start from the same place for everybody.
   */
  forgetPlayer(player: number, last: WalkerPose | null): void {
    const { ledger, freed, unpacked } = withoutPlayer(this.book, player)
    this.book = ledger
    for (const id of freed.filter((id) => this.isKnown(id))) {
      const held = last?.held.find((thing) => thing.id === id)
      if (held) this.told.set(id, lying(id, held.position, held.rotation))
      this.settle(id)
    }
    unpacked.filter((id) => this.isKnown(id)).forEach((id, n) => {
      const { x, y, z } = last?.feet ?? STILL_THERE
      const rotation = this.sim.physics.items.get(id)?.body.rotation() ?? { x: 0, y: 0, z: 0, w: 1 }
      if (last) this.told.set(id, lying(id, vec3(x, y + UNPACKED.above + UNPACKED.apart * n, z), rotation))
      this.settle(id)
    })
  }

  /** This player has another number from now on. */
  renumber(to: number): void {
    this.book = renumbered(this.book, this.me, to)
    this.me = to
    this.mine = new Set([...this.book].filter(([, { owner }]) => owner === to).map(([id]) => id))
  }

  /** All that differs from an untouched forest, for somebody who arrives later. */
  everything(): { readonly ledger: Ledger; readonly states: readonly ThingState[] } {
    const { physics, shovelId } = this.sim
    // Where an earlier walk left things that are too far away to exist here yet.
    const before = new Map(this.sim.waiting.map((thing) => [thing.id, thing]))
    const states = [...new Set([...this.book.keys(), shovelId])].flatMap((id): readonly ThingState[] => {
      const item = physics.items.get(id)
      const left = before.get(id)
      const state = item ? this.stateOf(item, physics.isAtRest(item) || !item.body.isEnabled()) : this.told.get(id) ?? (left && lying(id, left.position, left.rotation, !left.awake, left.fast))
      return state ? [state] : []
    })
    return { ledger: this.book, states }
  }

  /** Things that lie where another player said, too far from here to exist yet. They belong to the walk all the same. */
  get far(): readonly LyingThing[] {
    const { items } = this.sim.physics
    return [...this.awaited].flatMap((id): readonly LyingThing[] => {
      const state = this.told.get(id)
      const { holder, packedBy } = this.book.get(id) ?? UNTOUCHED
      return state && !items.has(id) && holder === null && packedBy === null ? [{ id, position: state.position, rotation: state.rotation, awake: !state.resting && !state.fixed, fast: state.fixed && id !== this.sim.shovelId }] : []
    })
  }

  /** The forest as somebody found it who was here before. */
  adopt(ledger: Ledger, states: readonly ThingState[]): void {
    this.book = new Map([...ledger].filter(([id]) => this.isThing(id)))
    this.renumber(this.me)
    this.sent.clear()
    const known = states.filter(({ id }) => this.isThing(id))
    // Whoever has been asked is believed, also about stones. One that somebody carries has no place, only a line in the book.
    this.pay([...this.book.keys(), ...known.map(({ id }) => id)].filter((id) => this.isNew(id)), WHOEVER)
    for (const state of known) this.told.set(state.id, state)
    for (const id of new Set([...this.book.keys(), ...known.map(({ id }) => id)])) this.settle(id)
    // Whatever this player has taken already is told again, and the others say whether nobody was faster.
    this.inHands = this.inPack = NOTHING
  }
}
