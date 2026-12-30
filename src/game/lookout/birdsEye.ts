import { clamp01, lerp, pulled, type Moving } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import type { FlightPose } from '../flyover/flight'
import type { Gaze } from '../ownPosture'
import { cameraBetween, drift, isOutside } from './rise'
import type { Perch, SpotSearch } from './spot'

/** Seconds without a key, a touch or a look around until the camera rises, and until it begins to look for its place. */
const QUIET = { rises: 15, looks: 9 } as const
/** Seconds up there after which nobody is taken to be looking any more: the screen of a phone must not stay on until its battery is empty. */
const FORGOTTEN = 600
/** A mouse on a table that trembles turns the view by less than this, radians. */
const TREMBLING = 0.02
/** Seconds that the way up and the way back take, and how closely the camera follows, per second: it begins and ends softly, also when it turns back halfway. */
const PACE = { up: { seconds: 6, follows: 1.3 }, down: { seconds: 1.3, follows: 6 } } as const
/** Closer to the head than this share of the way it is in there again. */
const HOME = 0.0008

/** What there is to know about the player in every step. */
export interface Sitter {
  /** They are on a seat, and neither on the way down nor up. */
  readonly sits: boolean
  /** The walk goes on: no panel is open, and no other camera flies. */
  readonly playing: boolean
  /** They can be drawn from outside. */
  readonly ready: boolean
  readonly gaze: Gaze
}
/** The camera above the player, `share` 0..1 of the way up to its `place`. `outside`: it has left their head. */
export interface Raised { readonly camera: FlightPose; readonly share: number; readonly place: Perch; readonly outside: boolean }

/**
 * Whoever sits and does nothing sees the forest with the eyes of a bird after a while: themselves, and what they have changed around them.
 * The player stays where they are, and the first key, click or tap brings the camera back into their head.
 */
export class BirdsEye {
  private quiet = 0
  private seen = { yaw: 0, pitch: 0 }
  private search: SpotSearch | null = null
  /** Where the camera is, or was before it came back. */
  private spot: Perch | null = null
  private rises = false
  /** Where the camera should be by now, and where it is, now and one step ago: shares of the way up. */
  private goal = 0
  private share: Moving = { at: 0, speed: 0 }
  private before = 0
  /** Seconds since it is up there. */
  private aloft = 0

  /** The camera is up there or on its way, and whatever the player does next only brings it back. */
  get on(): boolean { return this.rises }
  /** Somebody may still be looking at what it shows. */
  get isWatched(): boolean { return this.rises && this.aloft < FORGOTTEN }
  /** 0..1: how much of the way up it is, also on the way back. */
  get height(): number { return this.share.at }

  /** Somebody uses a key, a button or a finger. True if that brings the camera back, and should do nothing else. */
  stir(): boolean {
    const { rises } = this
    this.quiet = 0
    this.search = null
    this.rises = false
    // It turns back from where it is, not from where it should have been by now.
    if (rises) this.goal = Math.min(this.goal, this.share.at)
    return rises
  }

  /** Once for every step of the simulation. `look` begins to look for a place above the player. */
  step({ sits, playing, ready, gaze }: Sitter, look: () => SpotSearch): void {
    const looksAround = Math.max(Math.abs(gaze.yaw - this.seen.yaw), Math.abs(gaze.pitch - this.seen.pitch)) > TREMBLING
    if (looksAround) this.seen = { yaw: gaze.yaw, pitch: gaze.pitch }
    if (!sits || !playing || looksAround) this.stir()
    else this.quiet += STEP
    if (!this.rises) this.prepare(ready, look)
    this.move()
  }

  private prepare(ready: boolean, look: () => SpotSearch): void {
    // The next place is chosen when the camera is back: until then it needs the old one.
    if (this.quiet < QUIET.looks || this.share.at > 0) return
    this.search ??= look()
    this.search.step()
    if (this.quiet < QUIET.rises || !ready || !this.search.found) return
    this.spot = this.search.found
    this.aloft = 0
    this.rises = true
  }

  private move(): void {
    const { seconds, follows } = this.rises ? PACE.up : PACE.down
    this.goal = clamp01(this.goal + (this.rises ? STEP : -STEP) / seconds)
    if (this.goal === 1) this.aloft += STEP
    this.before = this.share.at
    this.share = pulled(this.share, this.goal, follows, STEP)
    if (this.goal === 0 && this.share.at < HOME) this.share = { at: 0, speed: 0 }
  }

  /** The camera between the last two steps, `alpha` of the way from one to the other. Null while it is in the head of the player. */
  cameraAt(alpha: number, gaze: Gaze): Raised | null {
    const share = lerp(this.before, this.share.at, alpha)
    if (!this.spot || share <= 0) return null
    const seconds = this.goal === 1 ? this.aloft + (alpha - 1) * STEP : this.aloft
    const camera = cameraBetween(gaze, this.spot, drift(this.spot.room, seconds), share)
    return { camera, share, place: this.spot, outside: isOutside(camera, gaze.eye) }
  }
}
