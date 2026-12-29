import { STEP } from '../../physics/physicsWorld'
import type { Stage, System } from './stage'
import { Watching } from './watching'

/** How long somebody played a walk, and how far they went on foot. */
export interface Logged { readonly seconds: number; readonly metres: number }

/**
 * Counts for the list of saved walks. Not the same as `Clock`, which goes on as long as the forest does: also behind the settings,
 * before the first step into the forest, and while a camera flies over it.
 */
export class Logbook implements System {
  private seconds = 0
  private metres = 0
  private paused = false
  /** What the feet had walked at the last step. */
  private before = 0

  constructor(private readonly stage: Stage) {}

  get logged(): Logged { return { seconds: this.seconds, metres: this.metres } }

  /** Nobody plays at the moment, although the forest goes on. */
  pause(paused: boolean): void { this.paused = paused }
  /** Go on with an earlier walk. */
  recall({ seconds, metres }: Logged): void {
    this.seconds = seconds
    this.metres = metres
  }

  step(): void {
    const { distanceWalked } = this.stage.player
    const metres = distanceWalked - this.before
    this.before = distanceWalked
    if (this.paused || this.stage.get(Watching).onlooker) return
    this.seconds += STEP
    this.metres += metres
  }
}
