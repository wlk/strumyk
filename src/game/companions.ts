import { lerp, lerp3, quatMix, type Quat, type Vec3 } from '../core/math'
import type { PhysicsWorld } from '../physics/physicsWorld'
import type { Swing } from '../player/figure'
import { turnBetween, type Stride } from '../player/gait'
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
  /** The number of this player in the room. Lower numbers go first where two could do the same thing. */
  self = 0

  constructor(private readonly physics: PhysicsWorld) {}

  get all(): readonly Companion[] { return [...this.walkers.values()] }
  get(id: number): Companion | null { return this.walkers.get(id) ?? null }

  receive(id: number, pose: WalkerPose, clock: number): void {
    const known = this.walkers.get(id)
    if (known) known.receive(pose, clock)
    else this.walkers = new Map([...this.walkers, [id, new Companion(id, pose, clock)]])
  }

  /** They left. Returns who it was, with their last pose. */
  remove(id: number): Companion | null {
    const gone = this.walkers.get(id) ?? null
    this.walkers = new Map([...this.walkers].filter(([other]) => other !== id))
    return gone
  }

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
