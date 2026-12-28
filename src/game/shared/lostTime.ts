import { STEP } from '../../physics/physicsWorld'

/** Whoever is so far behind the clock on the wall was in another tab, seconds. A slow computer falls behind as well, but not that far at once. */
const AWAY = 5

/** Browsers draw nothing in a hidden tab, so its player takes no steps. This is the time that passed for the others meanwhile. */
export class LostTime {
  /** How far the steps have come, on the clock of `now`, milliseconds. */
  private at: number

  /** `now`: milliseconds that only go forward. */
  constructor(private readonly now: () => number) { this.at = now() }

  /** This player took a step. */
  step(): void { this.at += STEP * 1000 }

  /** Seconds that were lost since the last call, or 0. */
  take(): number {
    const now = this.now()
    const seconds = (now - this.at) / 1000
    // In tests steps may be faster than the clock.
    if (seconds > 0 && seconds < AWAY) return 0
    this.at = now
    return Math.max(0, seconds)
  }
}
