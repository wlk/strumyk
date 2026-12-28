import { ease } from '../../core/math'
import { between, type Random } from '../../core/random'

/** Seconds until the wind takes another strength, how strong it then is compared to the weather, and how fast it gets there, per second. */
const GUST = { every: [2, 6], share: [0.4, 1.4], swells: 0.7 } as const

/** Wind comes in gusts. Leaves, twigs, grass and trunks all follow the same one. */
export class Gusts {
  private now = 0
  private goal = 0
  private left = 0

  constructor(private readonly random: Random) {}

  /** `wind` is what the weather says, 0..1. Returns the strength of this moment. */
  update(seconds: number, wind: number): number {
    this.left -= seconds
    if (this.left <= 0) {
      this.left = between(this.random, ...GUST.every)
      this.goal = between(this.random, ...GUST.share)
    }
    this.now += (this.goal * wind - this.now) * ease(GUST.swells, seconds)
    return this.now
  }
}
