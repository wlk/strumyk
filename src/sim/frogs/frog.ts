import type { FrogKind, FrogLook } from '../../config/frogs'
import type { Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { Leap } from './leap'
import type { Seat } from './shore'

/** What a frog is doing. Who hides lies in the mud at the bottom of the water and is not to be seen. */
export type FrogDoing = 'sits' | 'leaps' | 'dives' | 'hides' | 'rises' | 'floats' | 'swims' | 'climbs'

/** What makes one frog different from the next. Parts of the average, unless something else is said. */
export interface FrogTraits {
  readonly size: number
  /** How light it is. */
  readonly shade: number
  /** Below 0 greyer, above 0 redder, -1..1. */
  readonly warmth: number
  /** How strongly it is spotted, 0..1. */
  readonly patches: number
  readonly seed: number
  /** How far away it takes flight. */
  readonly shyness: number
  /** Seconds of quiet until it calls again. */
  readonly patience: number
}

/** A frog as others see it. */
export interface Frog {
  readonly id: number
  readonly look: FrogLook
  readonly isMale: boolean
  readonly self: FrogTraits
  readonly doing: FrogDoing
  /** Seconds since it began with that, and the share of it that is over, 0..1. */
  readonly since: number
  readonly share: number
  /** The ground below it, or the surface of the water while it floats and swims, and the same one step ago. */
  readonly x: number
  readonly y: number
  readonly z: number
  readonly before: Vec3
  /** Radians. A yaw of 0 looks along +x, more turns it toward -z, as three.js turns things. */
  readonly yaw: number
  /** How far its way leads up, radians: only in the air and under water. */
  readonly pitch: number
  /** How the ground rises under it, metres per metre along +x and +z: only where it sits. */
  readonly slope: { readonly x: number; readonly z: number }
  /** 1 when it begins to call, back to 0 when it is done. */
  readonly calling: number
}

const LARGER_FEMALE = 1.1
/** The most that is usual around the average. */
const VARIETY = { size: 0.13, shade: 0.28, shyness: 0.3 } as const
const PATIENCE = [14, 45] as const

/** Around 1, and mostly close to it. */
const about = (random: Random, much: number): number => 1 + (random() + random() - 1) * much

export const traitsOf = (random: Random, isMale: boolean): FrogTraits => ({
  size: about(random, VARIETY.size) * (isMale ? 1 : LARGER_FEMALE), shade: about(random, VARIETY.shade), warmth: random() + random() - 1, patches: random(), seed: random(),
  shyness: about(random, VARIETY.shyness), patience: between(random, ...PATIENCE),
})

const NO_LEAP: Leap = { seconds: 1, up: 0, ahead: 0 }

/** The same frog as `Pondlife` moves it. It is changed in place, sixty times a second. */
export class Creature implements Frog {
  doing: FrogDoing = 'hides'
  since = 0
  /** Seconds that it goes on with what it does. */
  lasts = Infinity
  x = 0
  y = 0
  z = 0
  readonly before = { x: 0, y: 0, z: 0 }
  yaw = 0
  wantedYaw = 0
  pitch = 0
  readonly slope = { x: 0, z: 0 }
  calling = 0
  /** Where a leap or a way through the water begins and ends. */
  readonly from = { x: 0, y: 0, z: 0 }
  readonly to = { x: 0, y: 0, z: 0 }
  flight = NO_LEAP
  /** The level way from its seat to the water, one metre long, and the seat that it swims to. */
  readonly way = { x: 1, z: 0 }
  goal: Seat | null = null
  /** Seconds until it leaves, because something scared it. */
  flinch = Infinity
  /** Seconds that nobody walked about near it. */
  calm = 0
  /** Seconds until it calls, turns or comes up again. */
  untilCall = 0
  untilTurn = 0
  untilUp = 0

  constructor(readonly id: number, readonly kind: FrogKind, readonly look: FrogLook, readonly isMale: boolean, readonly self: FrogTraits) {}

  get share(): number { return Math.min(1, this.since / this.lasts) }

  begin(doing: FrogDoing, lasts = Infinity): void {
    this.doing = doing
    this.lasts = lasts
    this.since = 0
    this.flinch = Infinity
    this.pitch = 0
    this.slope.x = this.slope.z = 0
    this.from.x = this.x
    this.from.y = this.y
    this.from.z = this.z
  }

  put(x: number, y: number, z: number): void {
    this.x = this.before.x = x
    this.y = this.before.y = y
    this.z = this.before.z = z
  }

  /** Turns toward a level direction. */
  face(x: number, z: number): void { this.wantedYaw = Math.atan2(-z, x) }
}
