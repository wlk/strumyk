import { describe, expect, it } from 'vitest'
import { mannerFor, type Lead, type Manner } from '../src/player/leading'

/** Somebody who wants to go so many degrees away from straight ahead. */
const toward = (degrees: number, size = 1): Lead => ({ forward: Math.cos((degrees * Math.PI) / 180) * size, right: Math.sin((degrees * Math.PI) / 180) * size })
const MANNERS: readonly Manner[] = ['behind', 'around']

describe('hands on a rock', () => {
  it('go behind it for the way ahead and around it for the way back or to the side, with any key or thumb', () => {
    for (const before of MANNERS) {
      for (const degrees of [0, 30, -45]) expect(mannerFor(toward(degrees), before), `${degrees}`).toBe('behind')
      for (const degrees of [90, -90, 135, 180]) expect(mannerFor(toward(degrees), before), `${degrees}`).toBe('around')
    }
  })

  it('stay where they are for a thumb that trembles between the two, and without a wish', () => {
    for (const before of MANNERS) {
      for (const degrees of [57, 60, 63]) expect(mannerFor(toward(degrees), before), `${degrees}`).toBe(before)
      expect(mannerFor(toward(180, 0.1), before)).toBe(before)
    }
  })
})
