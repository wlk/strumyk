import { lerp } from '../core/math'

/**
 * The ears of somebody who has been sitting still for a while open up. All of these are shares of what is heard on the way: how fast the stream
 * fades with the distance (`near`), the wind in the crowns, how far the voices of animals reach, and the music, which steps back.
 */
const OPEN = { near: 0.4, crowns: 1.6, reach: 2, music: 0.6 } as const

export type Hearing = Readonly<Record<keyof typeof OPEN, number>>

/** `stillness` 0..1: 0 for everybody who does not sit. */
export const hearingOf = (stillness: number): Hearing => {
  const opened = (most: number): number => lerp(1, most, stillness)
  return { near: opened(OPEN.near), crowns: opened(OPEN.crowns), reach: opened(OPEN.reach), music: opened(OPEN.music) }
}
