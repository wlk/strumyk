import { isPlayerName } from '../../config/playerName'
import type { Link } from '../../net/link'
import { MOST_PLAYERS } from '../../net/wire'
import { STEP } from '../../physics/physicsWorld'
import type { Daub } from '../../world/daub'
import { besideFeeder } from '../../world/feeder/place'
import { BEHIND, stepAt } from '../companions'
import { concernsOthers, type GameEvent, type Told } from '../events'
import type { Simulation } from '../simulation'
import { Building } from '../systems/building'
import { Erosion } from '../systems/erosion'
import { Rainwater } from '../systems/rainwater'
import { Skies, type WeatherEvent } from '../systems/skies'
import { SpareStones } from '../systems/spareStones'
import { isQuick, isSudden, type WalkerPose } from '../walkerPose'
import { charge, fullCredit, fullSpray, sprayLeft, WORK, workOf, type Credit } from './hearing'
import type { ThingOp } from './ledger'
import { LostTime } from './lostTime'
import { encode, MOST, parseAll, together, type Message, type RoomClimate } from './messages'
import { OwnPose } from './ownPose'
import { inParts, readSnapshot, writeSnapshot, type Snapshot } from './snapshot'
import { SharedThings, WHOEVER } from './things'

/** Steps between two messages about where the player and their things are: 15 times a second. */
const TELL_EVERY = 4
/** Steps between two messages about the ground. */
const GROUND_EVERY = 6
/** Pieces of an answer that go out at once, and steps between the pieces after that: the relay takes only so much at a time. */
const ANSWER = { atOnce: 20, every: 8 } as const
/** Whoever arrives stands this far from the one who was asked, metres. */
const BESIDE = 1.4
/** Most work that waits to be seen, as `workOf` counts it: what comes on top of it lets the oldest happen at once. */
const MOST_UNSEEN = 1000
/** Most that is kept to be done on top of an answer. A forest that takes longer to tell than this is asked of somebody else. */
const MOST_LATER = 5000
const NO_STONES: readonly number[] = []

/** What changes the forest for everybody. */
type Change = Extract<Message, { readonly type: 'op' | 'climate' | 'ground' | 'mud' | 'deed' | 'things' }>
/** Somebody left while this player was still being told about the forest. `last` is the last that was heard of them. */
interface Gone { readonly type: 'gone'; readonly last: WalkerPose | null }

/** While the player waits to be told what the forest is like. */
interface Waiting {
  /** The player who was asked. */
  readonly of: number
  /** The own question came back: what happens from here on is not part of the answer. */
  readonly asked: boolean
  readonly parts: readonly string[]
  /** Players who did not answer. */
  readonly silent: readonly number[]
}

export interface SharedHooks {
  /** Season and weather as this player has them. */
  readonly climate: () => RoomClimate
  /** The room has another season or weather now. `atOnce`: whoever has just come in finds it like that, no need to watch it change. */
  readonly onClimate: (now: RoomClimate, atOnce: boolean) => void
  /** The player knows what the forest is like and walks in it with the others; or nobody could tell. */
  readonly onArrived?: (found: boolean) => void
  /** Somebody sent far more than a walker would and is not listened to any more. */
  readonly onUnheard?: (player: number) => void
  /** Milliseconds that only go forward, to measure how much a player sends. The clock of the browser unless a test has its own. */
  readonly now?: () => number
}

/**
 * Keeps one forest for all players of a room, although each of them simulates their own. What a player does is told
 * to the others; what several could do at once is decided by the order in which the relay passes it on.
 * Alone, it only keeps the book of what was touched, for whoever comes later.
 */
export class SharedWorld {
  private readonly things: SharedThings
  private readonly own: OwnPose
  private link: Link | null = null
  private me = 0
  private others: readonly number[] = []
  private waiting: Waiting | null = null
  /** What happened after the own question, in the order in which it came. Filled in place: it can be thousands. */
  private later: (readonly [player: number, what: Change | Gone])[] = []
  private steps = 0
  /** Messages that add up are numbered, so that nobody counts one twice. */
  private count = 0
  private readonly seen = new Map<number, number>()
  /** What others told and this simulation repeats: not to be told again. */
  private readonly repeated = new WeakSet<GameEvent>()
  /** Own changes of the weather that the relay has not passed on yet. */
  private climates = 0
  /** Own doings with things that the relay has not passed on yet. */
  private pending: readonly ThingOp[] = []
  /** Players who have been told what the forest is like: nobody needs to hear it twice. */
  private answered: readonly number[] = []
  /** How much each of the others may still ask of this computer. */
  private readonly credit = new Map<number, Credit>()
  /** The splashes with drops that each player has left. */
  private readonly spray = new Map<number, Credit>()
  private answers: readonly { readonly to: number; readonly parts: readonly string[] }[] = []
  /** What the others are told next, all in one frame. */
  private outbox: readonly string[] = []
  /** The name of this player as the others know it. */
  private toldName = ''
  /** The last own pose, one step ago. */
  private before: WalkerPose | null = null
  private beforeWasTold = false
  /** Where this player looked in the last step. Null until their walk has begun: nobody is seen before that. */
  private gaze: { readonly yaw: number; readonly pitch: number } | null = null
  /** What others did, until they are seen doing it, and the step in which it was heard. Changed in place: it can be hundreds. */
  private readonly unseen: { readonly at: number; readonly work: number; readonly happen: () => void }[] = []
  private unseenWork = 0
  private readonly lost: LostTime

  constructor(private readonly sim: Simulation, private readonly hooks: SharedHooks) {
    this.things = new SharedThings(sim, 0)
    this.own = new OwnPose(sim)
    this.lost = new LostTime(() => this.now())
  }

  get player(): number { return this.me }
  get players(): readonly number[] { return this.others }
  get isWaiting(): boolean { return this.waiting !== null }
  /** Pieces of the answer that have arrived: as long as this grows, somebody is telling. */
  get received(): number { return this.waiting?.parts.length ?? 0 }
  /** The player who is being asked what the forest is like, or null. */
  get asking(): number | null { return this.waiting?.of ?? null }
  /** Nobody else is left who could be asked. */
  get isLastToAsk(): boolean {
    const { waiting } = this
    return waiting !== null && !this.others.some((id) => id !== waiting.of && !waiting.silent.includes(id))
  }
  get ledger(): SharedThings['ledger'] { return this.things.ledger }
  /** Things that others moved where this player has not been yet, for the saved walk. */
  get farThings(): SharedThings['far'] { return this.things.far }
  private get isAlone(): boolean { return !this.link || this.others.length === 0 }

  /** The player is in a room now. `players` are those who were there before. */
  enter(link: Link, you: number, players: readonly number[]): void {
    this.leave()
    this.link = link
    this.me = this.sim.companions.self = you
    this.sim.companions.expected = true
    this.things.renumber(you)
    this.others = players.filter((id) => id !== you)
    // Said in every room anew: those of the last one are not here.
    this.tellName()
    if (this.others.length > 0) this.ask([])
    else this.hooks.onArrived?.(true)
  }

  /** Walk on alone: the forest stays as it is, the others are gone from it. */
  leave(): void {
    this.catchUp()
    for (const id of this.others) this.forget(id)
    // What this player did and the room never heard of counts all the same: nobody is left who could have been first.
    for (const op of this.pending) this.things.apply(this.me, op)
    this.link = this.waiting = null
    this.later = []
    this.answers = this.outbox = this.pending = []
    this.before = null
    this.climates = 0
  }

  joined(player: number): void {
    if (player === this.me || this.others.includes(player)) return
    this.unknow(player)
    this.others = [...this.others, player]
    // Whoever comes is told the names of all who are there, by each of them.
    const name = this.sim.companions.ownName
    if (isPlayerName(name)) this.link?.toOne(player, encode({ type: 'name', name }))
    this.showTo(player)
  }

  /**
   * Whoever comes sees this player at once, and not only with the next step: in a hidden tab there is none, and most
   * who open a room leave the tab to send its address to somebody.
   */
  private showTo(player: number): void {
    if (!this.gaze || this.waiting) return
    this.link?.toOne(player, encode({ type: 'pose', pose: this.own.now(this.gaze.yaw, this.gaze.pitch), ago: 0 }))
  }

  /** Tell the others what this player is called now. A name is in no hurry, but it does not wait for the forest to arrive: the others see this walker before that. */
  private tellName(): void {
    const name = this.toldName = this.sim.companions.ownName
    if (this.others.length > 0 && isPlayerName(name)) this.link?.toOthers(encode({ type: 'name', name }))
  }

  left(player: number): void {
    if (!this.others.includes(player)) return
    this.catchUp()
    const last = this.forget(player)
    this.answers = this.answers.filter(({ to }) => to !== player)
    const { waiting } = this
    if (!waiting) return this.heapSoilOf(last)
    if (waiting.of === player) this.ask(waiting.silent)
    // An answer that was written before the own question came back knows that they left. A later one has to be put right.
    else if (waiting.asked) this.keep(player, { type: 'gone', last })
  }

  /** Whoever comes with this number next is somebody else. */
  private unknow(player: number): void {
    this.seen.delete(player)
    this.sim.companions.name(player, '')
    this.credit.delete(player)
    this.spray.delete(player)
    this.answered = this.answered.filter((id) => id !== player)
  }

  private forget(player: number): WalkerPose | null {
    this.others = this.others.filter((id) => id !== player)
    this.unknow(player)
    const last = this.sim.companions.remove(player)?.last ?? null
    this.things.forgetPlayer(player, last)
    return last
  }

  /** The soil in the backpack of somebody who left belongs to the forest. One of those who stay heaps it up where they stood, and tells the others. */
  private heapSoilOf(last: WalkerPose | null): void {
    if (!last || last.soil <= 0 || this.others.some((id) => id < this.me)) return
    this.sim.ground.heap(last.feet.x, last.feet.z, last.soil)
  }

  /** Ask the player who is in the room longest and has not been asked yet. */
  private ask(silent: readonly number[]): void {
    const of = this.others.find((id) => !silent.includes(id))
    this.later = []
    if (of === undefined || !this.link) {
      this.waiting = null
      this.hooks.onArrived?.(false)
      return
    }
    this.waiting = { of, asked: false, parts: [], silent }
    this.link.toAll(encode({ type: 'ask', of }))
  }

  private keep(player: number, what: Change | Gone): void {
    this.later.push([player, what])
    if (this.later.length > MOST_LATER) this.askAnother()
  }

  /** The one who was asked does not answer: ask somebody else. */
  askAnother(): void {
    if (this.waiting) this.ask([...this.waiting.silent, this.waiting.of])
  }

  /** The player changed season or weather, or the weather changed by itself: it changes for the whole room. `begins` as in the message. */
  changeClimate(begins: boolean, now = this.hooks.climate()): void {
    if (this.isAlone || this.waiting) return
    this.climates++
    this.link!.toAll(encode({ type: 'climate', ...now, begins }))
  }

  private weatherBegins({ weather, intensity }: WeatherEvent): void {
    this.changeClimate(true, { climate: { ...this.hooks.climate().climate, weather, intensity }, byItself: true })
  }

  /** Something that all players have to hear in the same order. Alone, it happens at once. */
  private order(op: ThingOp): void {
    // Also alone, nothing may overtake what is still on its way through the relay.
    if (this.isAlone && this.pending.length === 0) return this.things.apply(this.me, op)
    this.pending = [...this.pending, op]
    this.link!.toAll(encode({ type: 'op', op }))
  }

  /** Others are seen a moment in the past, and so is all that they do. */
  private whenSeen(message: Message, happen: () => void): void {
    const work = workOf(message)
    this.unseen.push({ at: stepAt(this.sim.time), work, happen })
    this.unseenWork += work
    // In a hidden tab no time passes, but the others go on. Whoever comes back must not have to wait for all that they did.
    while (this.unseenWork > MOST_UNSEEN && this.unseen.length > 0) this.happenNext()
  }

  private happenNext(): void {
    const { work, happen } = this.unseen.shift()!
    // Small errors must not add up for hours.
    this.unseenWork = this.unseen.length > 0 ? this.unseenWork - work : 0
    happen()
  }

  /** What was heard until then happens now, in the order in which it was heard. */
  private catchUp(step = Infinity): void { while (this.unseen.length > 0 && this.unseen[0]!.at <= step) this.happenNext() }

  /** Told with the next frame, 15 times a second: nothing here is in such a hurry that it needs one of its own. */
  private tell(message: Message): void { this.outbox = [...this.outbox, encode(message)] }

  private flush(): void {
    for (const frame of together(this.outbox)) this.link?.toOthers(frame)
    this.outbox = []
  }

  /** After every step of the simulation, with what happened in it. Returns whether the player took, put down, dug or heaped up something. */
  update(yaw: number, pitch: number, events: readonly GameEvent[]): boolean {
    this.steps++
    this.lost.step()
    this.rainOn()
    this.gaze = { yaw, pitch }
    this.catchUp(stepAt(this.sim.time) + 1 - BEHIND)
    this.things.step()
    if (this.sim.companions.ownName !== this.toldName) this.tellName()
    if (this.waiting) return false
    const touched = [...this.sim.get(Building).takeTouched(), ...this.sim.get(SpareStones).takeTouched()]
    // Mud that came off with wood is told before who has that wood now, or whoever decides there would let it fall once more.
    if (touched.length > 0 && !this.isAlone) {
      this.tellGround()
      this.flush()
    }
    const ops = this.things.ownOps()
    for (const op of ops) this.order(op)
    for (const event of events) if (event.type === 'weather') this.weatherBegins(event)
    const changed = ops.length > 0 || events.some((event) => event.type === 'soil' && !this.repeated.has(event))
    // What is hit or kicked goes where it goes for the one who did it.
    for (const event of events) if (event.type === 'strike' && event.target.type === 'item' && this.things.canClaim(event.target.id)) this.order(this.things.claim(event.target.id))
    for (const id of touched) if (this.things.canClaim(id)) this.order(this.things.claim(id))
    const isTurn = this.steps % TELL_EVERY === 0
    if (isTurn) for (const op of this.things.claims()) this.order(op)
    if (this.isAlone) {
      this.keepQuiet()
      return changed
    }
    const pose = this.own.now(yaw, pitch)
    const { before, beforeWasTold } = this
    const isBreak = before !== null && isSudden(before, pose)
    const isTelling = isTurn || isBreak || (before !== null && isQuick(before, pose))
    this.before = pose
    this.beforeWasTold = isTelling
    // Deeds first: a rock breaks the ice before the water comes out, and the others have to hear it in that order.
    for (const deed of this.sim.takeDeeds()) this.tell({ type: 'deed', count: ++this.count, deed })
    for (const event of events) if (concernsOthers(event) && !this.repeated.has(event)) this.tell({ type: 'told', event })
    if (this.steps % GROUND_EVERY === 0) this.tellGround()
    if (isTelling) {
      // Until the last step everything went on as it was.
      if (isBreak && !beforeWasTold) this.tell({ type: 'pose', pose: before, ago: 1 })
      this.tell({ type: 'pose', pose, ago: 0 })
      const things = this.things.ownStates()
      if (things.length > 0) this.tell({ type: 'things', things })
      this.flush()
    }
    if (this.steps % ANSWER.every === 0) this.answerMore(1)
    return changed
  }

  /** Nobody is there to hear: only the book is kept. */
  private keepQuiet(): void {
    this.before = null
    this.sim.takeDeeds()
    if (this.steps % GROUND_EVERY !== 0) return
    this.sim.ground.takeEdits()
    this.daub.takeChanges()
  }

  private get daub(): Daub { return this.sim.get(Building).daub }

  /** Soil in the ground, and on wood and stones. */
  private tellGround(): void {
    const lumps = this.daub.takeChanges()
    for (let from = 0; from < lumps.length; from += MOST.lumps) this.tell({ type: 'mud', count: ++this.count, lumps: lumps.slice(from, from + MOST.lumps) })
    const edits = this.sim.ground.takeEdits()
    if (!edits) return
    for (let from = 0; from < edits.cells.length; from += MOST.cells) {
      this.tell({ type: 'ground', count: ++this.count, edits: { cells: edits.cells.subarray(from, from + MOST.cells), deltas: edits.deltas.subarray(from, from + MOST.cells) } })
    }
  }

  /** What the relay passed on from a player; own messages to all come back here too. */
  receive(from: number, body: string): void {
    if (!this.link || !Number.isInteger(from) || from < 0 || from >= MOST_PLAYERS) return
    const own = from === this.me
    if (!own && !this.others.includes(from)) return
    const messages = parseAll(body)
    if (!messages) {
      if (!own && !this.afford(from, WORK.nonsense)) this.unhear(from)
      return
    }
    // One after the other: whose stones they are, and with it their price, may have been said just before.
    const isLate = this.waiting !== null
    for (const message of messages) {
      const stones = message.type === 'things' ? this.things.newStones(from, message.things, isLate) : NO_STONES
      if (!own && !this.afford(from, workOf(message) + stones.length * WORK.stone)) return this.unhear(from)
      this.things.pay(stones, isLate ? WHOEVER : from)
      this.hear(from, message)
    }
  }

  /** Counts what a player asks of this computer. False once it is more than they may. */
  private afford(from: number, work: number): boolean {
    const now = this.now()
    const credit = charge(this.credit.get(from) ?? fullCredit(now), work, now)
    this.credit.set(from, credit)
    return credit.left >= 0
  }

  /** Milliseconds, for what players may ask of this computer. */
  private now(): number { return this.hooks.now?.() ?? performance.now() }

  /** Somebody asks more of this computer than a walker ever would: for this player they are gone. */
  private unhear(player: number): void {
    this.left(player)
    this.hooks.onUnheard?.(player)
  }

  private hear(from: number, message: Message): void {
    if (message.type === 'ask') return this.asked(from, message.of)
    // Only what all have to hear in one order comes back to the one who sent it.
    if (from === this.me && message.type !== 'op' && message.type !== 'climate') return
    if (message.type === 'pose') return this.sim.companions.receive(from, message.pose, this.sim.time - message.ago * STEP)
    if (message.type === 'name') return this.sim.companions.name(from, message.name)
    if (message.type === 'state') return this.collect(from, message)
    if (message.type === 'told') return this.waiting ? undefined : this.whenSeen(message, () => this.repeat(from, message.event))
    if (!this.waiting) return this.actWhenSeen(from, message)
    // What came before the own question is part of the answer; what comes after it is done on top.
    if (this.waiting.asked) this.keep(from, message)
  }

  /** Who has a thing and what weather it is counts at once, or players would not agree. All else happens when it is seen. */
  private actWhenSeen(from: number, message: Change): void {
    if (from === this.me || message.type === 'climate') return this.act(from, message)
    if (message.type === 'op') this.things.apply(from, message.op)
    this.whenSeen(message, () => { if (message.type === 'op') this.things.settle(message.op.id); else this.act(from, message) })
  }

  private repeat(from: number, event: Told): void {
    if (this.waiting) return
    const now = this.now()
    const spray = sprayLeft(this.spray.get(from) ?? fullSpray(now), now)
    const heard = this.sim.hear(event, spray.left >= 1)
    // Only water that flew has cost something: a splash on dry ground or under ice takes nothing from the next one.
    if (heard.type === 'splash') this.spray.set(from, heard.drops.length > 0 ? { ...spray, left: spray.left - 1 } : spray)
    this.repeated.add(heard)
  }

  private asked(from: number, of: number): void {
    const { waiting } = this
    if (from === this.me) {
      // Only the question that is still open: one to somebody who left in the meantime may come back late.
      if (waiting && !waiting.asked && waiting.of === of) this.waiting = { ...waiting, asked: true }
    } else if (of === this.me && !waiting && !this.answered.includes(from)) {
      this.answered = [...this.answered, from]
      // All that was heard before the question is part of the answer.
      this.catchUp()
      this.answer(from)
    }
  }

  /** While this player was in another tab, rain fell on all others, or dried. Before anybody goes by it, and before the weather is another one. */
  private rainOn(): void {
    const seconds = this.lost.take()
    if (seconds > 0 && !this.isAlone) this.sim.get(Rainwater).passes(seconds)
  }

  /** Another player tells what season and weather it is now. */
  private turnTo({ climate, byItself, begins }: Extract<Message, { readonly type: 'climate' }>): void {
    this.rainOn()
    const skies = this.sim.get(Skies)
    // Before anybody goes by it, or it would be there at once, and as if somebody liked it as strong as that.
    if (byItself) skies.follow(climate, begins)
    this.hooks.onClimate({ climate, byItself }, false)
    if (begins && !byItself) skies.choose()
  }

  private act(from: number, message: Change): void {
    if (message.type === 'op') {
      if (from === this.me) this.pending = this.pending.slice(1)
      this.things.apply(from, message.op)
      if (from !== this.me) this.things.settle(message.op.id)
      return
    }
    if (message.type === 'climate') {
      // The last change counts for everybody: while an own one is on its way, it is the later one.
      if (from === this.me) this.climates = Math.max(0, this.climates - 1)
      else if (this.climates === 0) this.turnTo(message)
      return
    }
    if (message.type === 'things') return this.things.follow(from, message.things)
    if (message.count <= (this.seen.get(from) ?? 0)) return
    this.seen.set(from, message.count)
    if (message.type === 'deed') return this.sim.repeat(message.deed)
    if (message.type === 'mud') return this.daub.apply(message.lumps)
    this.sim.get(Erosion).heard(message.edits)
    this.sim.ground.applyEdits(message.edits)
  }

  /** Tell somebody who arrived what the forest is like at this moment. */
  private answer(to: number): void {
    this.rainOn()
    // What this player has done is told to everybody first, so that it is in the answer and nowhere else.
    for (const deed of this.sim.takeDeeds()) this.tell({ type: 'deed', count: ++this.count, deed })
    this.tellGround()
    this.flush()
    const { x, z } = this.sim.player.feet
    const birdsUp = this.sim.birdsUp === null ? null : this.sim.time - this.sim.birdsUp
    const { ledger, states } = this.things.everything()
    const text = writeSnapshot({ ...this.hooks.climate(), seen: new Map([...this.seen, [this.me, this.count]]), ledger, things: states, ground: this.sim.ground.allEdits(), mud: [...this.daub.all], birdsUp, rain: this.sim.get(Rainwater).gathered, spot: { x, z } })
    this.answers = [...this.answers.filter((answer) => answer.to !== to), { to, parts: inParts(text).map((part, n, all) => encode({ type: 'state', part: n, of: all.length, text: part })) }]
    this.answerMore(ANSWER.atOnce)
  }

  private answerMore(most: number): void {
    const [first, ...rest] = this.answers
    if (!first || !this.link) return
    for (const part of first.parts.slice(0, most)) this.link.toOne(first.to, part)
    this.answers = first.parts.length > most ? [{ to: first.to, parts: first.parts.slice(most) }, ...rest] : rest
  }

  private collect(from: number, { part, of, text }: Extract<Message, { readonly type: 'state' }>): void {
    const { waiting } = this
    if (!waiting || from !== waiting.of || part !== waiting.parts.length) return
    const parts = [...waiting.parts, text]
    if (parts.length < of) {
      this.waiting = { ...waiting, parts }
      return
    }
    const snapshot = readSnapshot(parts.join(''))
    if (snapshot) this.arrive(snapshot)
    else this.ask([...waiting.silent, waiting.of])
  }

  private arrive({ climate, byItself, seen, ledger, things, ground, mud, birdsUp, rain, spot }: Snapshot): void {
    const { sim, later } = this
    // What they hear is as it is now, however long they waited for it.
    this.lost.take()
    this.waiting = null
    this.later = []
    // Whatever weather they find is no choice of theirs, nor how strong it is.
    sim.get(Skies).follow(climate)
    this.hooks.onClimate({ climate, byItself }, true)
    sim.ground.applyEdits(ground)
    const angle = this.me * 2.4
    sim.teleport(...besideFeeder(spot.x + Math.cos(angle) * BESIDE, spot.z + Math.sin(angle) * BESIDE))
    this.things.adopt(ledger, things)
    // Which things it holds is told with them. Others may only have come to lie on it.
    this.daub.apply(mud, 'before')
    sim.birdsWereUp(birdsUp)
    sim.get(Rainwater).stands(rain)
    this.seen.clear()
    for (const [player, count] of seen) if (player !== this.me) this.seen.set(player, count)
    for (const [from, what] of later) {
      if (what.type !== 'gone') this.act(from, what)
      else {
        this.seen.delete(from)
        this.things.forgetPlayer(from, what.last)
      }
    }
    this.hooks.onArrived?.(true)
  }
}
