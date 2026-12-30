import { add, levelLength, type Vec3 } from '../core/math'
import { STEP, type PhysicsWorld } from '../physics/physicsWorld'
import { looksOf, lookOf, type Look } from '../player/look'
import { startClimb, type Climb } from '../player/ontoTrunk'
import { swayed, swayOf, swingingAt, swingingBetween, swungOn, type Swinging } from '../player/sway'
import { poseBetween, type Held, type WalkerPose } from './walkerPose'

export type { WalkerPose } from './walkerPose'

/**
 * Others are shown this many steps in the past: there is always a later pose to move toward. All that they do is seen just
 * as late, or a stone would fly off before the hand opens.
 */
export const BEHIND = 6
/** Poses older than this are of no use, steps. */
const KEPT = 60
/** Steps since the beginning. The clock itself adds up small errors. */
export const stepAt = (clock: number): number => Math.round(clock / STEP)

/** `at`: the step in which it was so. */
interface Sample { readonly at: number; readonly pose: WalkerPose }
const speedOf = ({ motion }: WalkerPose): number => levelLength(motion)

/** One other player: the last poses that arrived, and where that puts them now. */
export class Companion {
  private samples: readonly Sample[]
  private shown: readonly [now: WalkerPose, before: WalkerPose]
  /** The step in which it was as it is shown now. */
  private showing: number
  /** How their body swings with their steps, now and one step ago. */
  private swinging: readonly [now: Swinging, before: Swinging]
  /** Onto a trunk. What follows from the plan is worked out once. */
  private climb: Climb | null = null

  constructor(readonly id: number, pose: WalkerPose, clock: number) {
    this.samples = [{ at: stepAt(clock), pose }]
    this.shown = [pose, pose]
    this.showing = stepAt(clock) - BEHIND
    const swinging = swingingAt(speedOf(pose))
    this.swinging = [swinging, swinging]
  }

  /** As they are in this step of the simulation. */
  get now(): WalkerPose { return this.shown[0] }
  /** The last pose that arrived, not smoothed: all players have the same one. */
  get last(): WalkerPose { return this.samples.at(-1)!.pose }

  /** Where their hands have a thing first, that they are not seen with yet. They may have held it before, somewhere else. */
  firstWith(id: number): Held | null {
    for (const { at, pose } of this.samples) {
      const held = at >= this.showing && pose.held.find((thing) => thing.id === id)
      if (held) return held
    }
    return null
  }

  /** Between the last two steps, for the picture. */
  poseAt(alpha: number): WalkerPose { return poseBetween(this.shown[1], this.shown[0], alpha) }

  /** Their eyes with the head held level, in the world. `pose` is that of the same moment. */
  levelIn({ feet, eyes, yaw, stride }: WalkerPose, alpha: number): Vec3 {
    const [now, before] = this.swinging
    return swayed(add(feet, eyes), yaw, swayOf(stride, swingingBetween(before, now, alpha)))
  }

  climbIn({ climb: plan }: WalkerPose): Climb | null {
    if (!plan) return null
    const isKnown = this.climb && [this.climb.from, this.climb.to].every(({ x, y, z }, n) => { const p = n === 0 ? plan.from : plan.to; return x === p.x && y === p.y && z === p.z })
    this.climb = isKnown ? this.climb! : startClimb(plan)
    return { ...this.climb, time: plan.time }
  }

  receive(pose: WalkerPose, clock: number): void {
    const now = stepAt(clock)
    // What arrives last happened last, also if the network passed on several at once. In a hidden tab no time passes, and one is enough.
    this.samples = [...this.samples.filter(({ at }) => at < now && now - at < KEPT), { at: now, pose }]
  }

  step(clock: number): void {
    const time = this.showing = stepAt(clock) - BEHIND
    const later = this.samples.findIndex(({ at }) => at >= time)
    const [a, b] = later < 0 ? [this.samples.at(-1)!, this.samples.at(-1)!] : [this.samples[Math.max(0, later - 1)]!, this.samples[later]!]
    const pose = a === b ? b.pose : poseBetween(a.pose, b.pose, (time - a.at) / (b.at - a.at))
    this.shown = [pose, this.shown[0]]
    this.swinging = [swungOn(this.swinging[0], speedOf(pose), pose.grounded, STEP), this.swinging[0]]
  }
}

/**
 * The other players in the room, as this simulation knows them: they walk through it, carry things and startle birds,
 * but everything they do is decided where they play.
 */
export class Companions {
  private walkers: ReadonlyMap<number, Companion> = new Map()
  /** The player has entered a room: from now on somebody can appear in any picture. */
  expected = false
  private number = 0
  private called = ''
  /** What the others call themselves. A name can be known before its walker is seen. */
  private names: ReadonlyMap<number, string> = new Map()
  /** What everybody wears, until somebody comes, goes or changes their name. */
  private worn: ReadonlyMap<number, Look> | null = null

  constructor(private readonly physics: PhysicsWorld) {}

  /** The number of this player in the room. Lower numbers go first where two could do the same thing. */
  get self(): number { return this.number }
  set self(number: number) {
    this.number = number
    this.worn = null
  }

  /** What this player is called. Empty as long as no name is chosen. */
  get ownName(): string { return this.called }
  set ownName(name: string) {
    this.called = name
    this.worn = null
  }

  get all(): readonly Companion[] { return [...this.walkers.values()] }
  get(id: number): Companion | null { return this.walkers.get(id) ?? null }

  receive(id: number, pose: WalkerPose, clock: number): void {
    const known = this.walkers.get(id)
    if (known) return known.receive(pose, clock)
    this.walkers = new Map([...this.walkers, [id, new Companion(id, pose, clock)]])
    this.worn = null
  }

  /** They left. Returns who it was, with their last pose. */
  remove(id: number): Companion | null {
    const gone = this.walkers.get(id) ?? null
    this.walkers = new Map([...this.walkers].filter(([other]) => other !== id))
    this.worn = null
    return gone
  }

  /** Another player says what they are called. An empty name is none. */
  name(id: number, name: string): void {
    if (this.nameOf(id) === name) return
    this.names = new Map([...[...this.names].filter(([other]) => other !== id), ...(name === '' ? [] : [[id, name] as const])])
    this.worn = null
  }

  nameOf(id: number): string { return this.names.get(id) ?? '' }

  /** Asked for every walker in every picture: worked out only when something changed. */
  private get looks(): ReadonlyMap<number, Look> { return (this.worn ??= this.dress()) }

  private dress(): ReadonlyMap<number, Look> {
    const others = [...new Set([...this.walkers.keys(), ...this.names.keys()])].filter((id) => id !== this.number)
    return looksOf([{ id: this.number, name: this.called }, ...others.map((id) => ({ id, name: this.nameOf(id) }))])
  }

  /** What this player wears, and what the others see them in. */
  get ownLook(): Look { return this.looks.get(this.number)! }
  /** What another player wears: the same on every computer of the room. */
  lookOf(id: number): Look { return this.looks.get(id) ?? lookOf(this.nameOf(id)) }

  step(clock: number): void {
    for (const walker of this.walkers.values()) {
      walker.step(clock)
      for (const { id, position, rotation } of walker.now.held) {
        const item = this.physics.items.get(id)
        // Nobody moves what somebody else carries.
        if (!item || this.physics.carrierOf(id) !== walker.id) continue
        item.body.setNextKinematicTranslation(position)
        item.body.setNextKinematicRotation(rotation)
      }
    }
  }

  /** How many of the others are first in line, because they have been here longer. */
  get earlier(): number {
    let count = 0
    for (const { id } of this.walkers.values()) if (id < this.self) count++
    return count
  }

  /** Whether it is this player who looks after a place: nobody with a lower number is within `reach` metres of it along the stream. */
  keeps(x: number, reach: number): boolean {
    for (const { id, last } of this.walkers.values()) if (id < this.self && Math.abs(last.feet.x - x) < reach) return false
    return true
  }
}
