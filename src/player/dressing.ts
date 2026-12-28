import type { EnvironmentState } from '../config/environment'
import type { Vec3 } from '../core/math'
import { between, createRandom } from '../core/random'
import { clothingFor, hasHood, isSame, type Clothing } from './clothing'
import { fallingOn, HoodMotion } from './hood'
import type { Look } from './look'

/** So long the weather has to stay as it is until somebody changes, seconds. A season that comes passes through all others on its way. */
const WAITS = { least: 0.8, most: 5 } as const
/** Waits are their own sequence: the hood has one from the same seed. */
const WAIT_SEED = 811

/** `hood`: 0 lies behind the neck, 1 is over the head. */
export interface Dressed { readonly clothing: Clothing; readonly hood: number }

/**
 * Somebody who dresses for the weather. All computers of a room know the same weather and the same looks, so everybody sees the
 * same clothes, and no message has to tell of them. `seed`: everybody takes their own time.
 */
export class Dressing {
  private readonly hood: HoodMotion
  private readonly wait: number
  private worn: Clothing | null = null
  private wanted: Clothing | null = null
  /** Seconds since these clothes would be the right ones. */
  private since = 0
  private up = 0

  constructor(seed = 0) {
    this.hood = new HoodMotion(seed)
    this.wait = between(createRandom(seed ^ WAIT_SEED), WAITS.least, WAITS.most)
  }

  /** `keepsDry`: whether rain does not get to a place. Left out, only the roof of the tower does that. */
  update(environment: Pick<EnvironmentState, 'temperature' | 'rainRate' | 'snowRate'>, head: Vec3, look: Look, dt: number, keepsDry?: (place: Vec3) => boolean): Dressed {
    const wanted = clothingFor(environment, look.chilly)
    // Nobody saw how somebody who was not here before got dressed.
    this.worn ??= wanted
    this.since = this.wanted && isSame(wanted, this.wanted) ? this.since + dt : 0
    this.wanted = wanted
    // A coat comes off when its hood is down.
    const canChange = hasHood(wanted) || this.up === 0
    if (this.since > this.wait && canChange && !isSame(wanted, this.worn)) this.worn = wanted
    const covers = hasHood(this.worn)
    this.up = this.hood.update(covers ? fallingOn(head, environment, keepsDry) : 0, look.hood && covers && hasHood(wanted), dt)
    return { clothing: this.worn, hood: this.up }
  }
}
