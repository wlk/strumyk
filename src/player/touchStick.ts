import { clamp } from '../core/math'

/** What a thumb on the screen asks for. Same meaning as in MoveIntent. */
export interface Steering {
  readonly forward: number
  readonly right: number
  readonly slow: boolean
  readonly run: boolean
}
export const NO_STEERING: Steering = Object.freeze({ forward: 0, right: 0, slow: false, run: false })

/** Shares of the radius of the stick. A resting thumb is never quite still; running needs a clear pull beyond the ring. */
const DEAD = 0.12
const RUN = 1.35
/** Running leads ahead: least share of the pull that points forward. */
const AHEAD = 0.6
/** Up to this much the player walks quietly, which is half as fast. */
const SLOW = 0.5

/** From the way the thumb has moved since it came down, in pixels, y down as on the screen. */
export const steer = (dx: number, dy: number, radius: number): Steering => {
  const pull = Math.hypot(dx, dy) / radius
  const size = clamp((pull - DEAD) / (1 - DEAD), 0, 1)
  if (size === 0) return NO_STEERING
  const slow = size <= SLOW
  // Twice the way at half the speed: the pace grows evenly across the border.
  const share = (slow ? size / SLOW : size) / (pull * radius)
  return { forward: -dy * share, right: dx * share, slow, run: pull > RUN && -dy > AHEAD * pull * radius }
}
