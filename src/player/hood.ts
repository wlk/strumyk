import type { EnvironmentState } from '../config/environment'
import { clamp, type Vec3 } from '../core/math'
import { between, createRandom } from '../core/random'
import { isSheltered } from '../world/daylight'

/** Hoods go up when more than this falls from the sky, and may come down when it is less than the other. Shares of the heaviest rain or snow. */
const FALLS = { up: 0.15, down: 0.05 } as const
/** Nobody reacts at once: seconds until somebody puts the hood up, and until they trust the sky again. */
const WAITS = { up: { least: 0.4, most: 4 }, down: { least: 4, most: 14 } } as const
/** Seconds for the way over the head. */
const TAKES = 0.6

/** How much falls on a head at this place, 0..1. Under a roof it is nothing. */
export const fallingOn = (head: Vec3, { rainRate, snowRate }: Pick<EnvironmentState, 'rainRate' | 'snowRate'>, keepsDry: (place: Vec3) => boolean = isSheltered): number =>
  keepsDry(head) ? 0 : Math.max(rainRate, snowRate)

/** When somebody puts up the hood of the jacket. `seed`: everybody takes their own time. */
export class HoodMotion {
  private readonly waits: { readonly up: number; readonly down: number }
  private wanted: boolean | null = null
  /** Seconds since the sky and the hood do not go together. */
  private since = 0
  private up = 0

  constructor(seed = 0) {
    const random = createRandom(seed)
    this.waits = { up: between(random, WAITS.up.least, WAITS.up.most), down: between(random, WAITS.down.least, WAITS.down.most) }
  }

  /** 0 lies behind the neck, 1 is over the head. `falling` is what falls here, 0..1; `always`: whoever likes the hood up keeps it up. */
  update(falling: number, always: boolean, dt: number): number {
    // Nobody saw how somebody who was not here before put it up.
    if (this.wanted === null) this.up = Number((this.wanted = always || falling > FALLS.up))
    const wants = always || falling > (this.wanted ? FALLS.down : FALLS.up)
    this.since = wants === this.wanted ? 0 : this.since + dt
    if (this.since > (wants ? this.waits.up : this.waits.down)) {
      this.wanted = wants
      this.since = 0
    }
    this.up = clamp(this.up + (this.wanted ? dt : -dt) / TAKES, 0, 1)
    return this.up
  }
}
