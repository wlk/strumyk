import { lerp, lerp3, quatMix, type Quat, type Vec3 } from '../core/math'
import type { PhysicsWorld } from '../physics/physicsWorld'
import type { Swing } from '../player/figure'
import { turnBetween, type Stride } from '../player/gait'
import { looksOf, lookOf, type Look } from '../player/look'
import type { Pace } from '../player/player'

/** Another player as they are seen at one moment. */
export interface WalkerPose {
  readonly feet: Vec3
  readonly yaw: number
  readonly pitch: number
  /** Height of the eyes above the feet with the head held level: less while crouching. */
  readonly eyes: number
  /** Metres per second. */
  readonly motion: Vec3
  readonly grounded: boolean
  readonly stride: Stride
  readonly pace: Pace
  /** What they carry, and where it is. */
  readonly held: { readonly id: number; readonly position: Vec3; readonly rotation: Quat } | null
  /** The branch they pull, and where the hands are on it, in its own space. */
  readonly drag: { readonly id: number; readonly anchor: Vec3 } | null
  /** As in `Swing`. Whoever sees a boot that `sweeps` through leaves looks for the floor below it in their own forest. */
  readonly kick: (Omit<Swing, 'floor'> & { readonly sweeps: boolean }) | null
  /** The trunk they shake, and how far the hands push it, metres. */
  readonly shaking: { readonly point: Vec3; readonly push: number } | null
  /** Something has just left their hands with force. */
  readonly thrown: boolean
  /** Loose soil in their backpack, cubic metres. */
  readonly soil: number
}

/** Others are shown this far in the past, seconds: there is always a later pose to move toward. */
const BEHIND = 0.1
/** Poses older than this are of no use, seconds. */
const KEPT = 1
/** While the game stands still, in a hidden tab, time does not pass: no more than these are kept. */
const MOST_KEPT = 30
/** Further apart than this, two poses are a jump to another place and not a walk, metres. */
const JUMP = 6

interface Sample { readonly at: number; readonly pose: WalkerPose }

const between = (a: WalkerPose, b: WalkerPose, t: number): WalkerPose => {
  if (Math.hypot(b.feet.x - a.feet.x, b.feet.z - a.feet.z) > JUMP) return b
  const steps = lerp(a.stride.count + a.stride.progress, b.stride.count + b.stride.progress, t)
  const nearer = t < 0.5 ? a : b
  return {
    feet: lerp3(a.feet, b.feet, t), yaw: a.yaw + turnBetween(a.yaw, b.yaw) * t, pitch: lerp(a.pitch, b.pitch, t), eyes: lerp(a.eyes, b.eyes, t),
    motion: lerp3(a.motion, b.motion, t), grounded: nearer.grounded, pace: b.pace,
    stride: { count: Math.floor(steps), progress: steps - Math.floor(steps), length: b.stride.length },
    held: a.held && b.held && a.held.id === b.held.id
      ? { id: b.held.id, position: lerp3(a.held.position, b.held.position, t), rotation: quatMix(a.held.rotation, b.held.rotation, t) }
      : nearer.held,
    drag: b.drag,
    kick: a.kick && b.kick ? { stretch: lerp(a.kick.stretch, b.kick.stretch, t), at: lerp3(a.kick.at, b.kick.at, t), sweeps: nearer.kick!.sweeps } : nearer.kick,
    shaking: a.shaking && b.shaking ? { point: b.shaking.point, push: lerp(a.shaking.push, b.shaking.push, t) } : nearer.shaking,
    thrown: b.thrown, soil: b.soil,
  }
}

/** One other player: the last poses that arrived, and where that puts them now. */
export class Companion {
  private samples: readonly Sample[]
  private shown: readonly [now: WalkerPose, before: WalkerPose]

  constructor(readonly id: number, pose: WalkerPose, clock: number) {
    this.samples = [{ at: clock, pose }]
    this.shown = [pose, pose]
  }

  /** As they are in this step of the simulation. */
  get now(): WalkerPose { return this.shown[0] }
  /** The last pose that arrived, not smoothed: all players have the same one. */
  get last(): WalkerPose { return this.samples.at(-1)!.pose }

  /** Between the last two steps, for the picture. */
  poseAt(alpha: number): WalkerPose { return between(this.shown[1], this.shown[0], alpha) }

  receive(pose: WalkerPose, clock: number): void {
    this.samples = [...this.samples.filter(({ at }) => clock - at < KEPT), { at: clock, pose }].slice(-MOST_KEPT)
  }

  step(clock: number): void {
    const time = clock - BEHIND
    const later = this.samples.findIndex(({ at }) => at >= time)
    const [a, b] = later < 0 ? [this.samples.at(-1)!, this.samples.at(-1)!] : [this.samples[Math.max(0, later - 1)]!, this.samples[later]!]
    const pose = a === b ? b.pose : between(a.pose, b.pose, (time - a.at) / (b.at - a.at))
    this.shown = [pose, this.shown[0]]
  }
}

/**
 * The other players in the room, as this simulation knows them: they walk through it, carry things and startle birds,
 * but everything they do is decided where they play.
 */
export class Companions {
  private walkers: ReadonlyMap<number, Companion> = new Map()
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
      const { held } = walker.now
      const item = held && this.physics.items.get(held.id)
      if (!item || !this.physics.isCarried(item.id)) continue
      item.body.setNextKinematicTranslation(held.position)
      item.body.setNextKinematicRotation(held.rotation)
    }
  }

  /** Whether it is this player who looks after a place: nobody with a lower number is within `reach` metres of it along the stream. */
  keeps(x: number, reach: number): boolean {
    for (const { id, last } of this.walkers.values()) if (id < this.self && Math.abs(last.feet.x - x) < reach) return false
    return true
  }
}
