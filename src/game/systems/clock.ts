import { STEP } from '../../physics/physicsWorld'
import type { System } from './stage'

/** How often the player takes notice of what is around them, seconds. */
export const NOTICE_SECONDS = 0.25

/** Time spent in the forest, seconds. */
export class Clock implements System {
  private seconds = 0

  get time(): number { return this.seconds }
  step(): void { this.seconds += STEP }
  /** Go on with an earlier walk. Only before the first step, nothing may have looked at the clock yet. */
  set(seconds: number): void { this.seconds = seconds }
}

/** For what is done now and then only: ask in every step, it says yes once in so many seconds. */
export const every = (seconds: number, first = seconds): (() => boolean) => {
  let left = first
  return () => {
    left -= STEP
    if (left > 0) return false
    left = seconds
    return true
  }
}
