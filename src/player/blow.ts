import { smoothstep } from '../core/math'

/** A blow with a stick or a stone: the arm is drawn back, comes down, stays there for a moment, and goes back. Seconds. */
const BLOW = { raise: 0.18, strike: 0.12, stay: 0.05, back: 0.2 } as const
/** Seconds from the beginning until it lands on something. */
export const BLOW_LANDS = BLOW.raise + BLOW.strike
const OVER = BLOW_LANDS + BLOW.stay + BLOW.back
/** The arm is drawn back only this far, compared with a throw. */
const DRAWN = 0.7

export const isOver = (time: number): boolean => time >= OVER
/** How far the arm is drawn back, and how far it has come down, 0..1, so many seconds after the beginning. */
export const blowAt = (time: number): { readonly drawn: number; readonly struck: number } => {
  const down = smoothstep(BLOW.raise, BLOW_LANDS, time)
  return { drawn: DRAWN * smoothstep(0, BLOW.raise, time) * (1 - down), struck: down * (1 - smoothstep(BLOW_LANDS + BLOW.stay, OVER, time)) }
}
