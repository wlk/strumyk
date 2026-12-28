import { describe, expect, it } from 'vitest'
import { STEP } from '../src/physics/physicsWorld'
import { FACING_AHEAD, facingOn, hipsFor, isBackwards, turnOf, type Facing } from '../src/player/facing'
import { SIDES, type Side } from '../src/player/skeleton'

const LEFT = Math.PI / 2
/** Somebody who goes this way for a while, radians to the left of the view. */
const walk = (from: Facing, way: number | null, seconds: number, ahead: Side = 'left'): Facing => {
  let facing = from
  for (let time = 0; time < seconds; time += STEP) facing = facingOn(facing, way, ahead, STEP)
  return facing
}

describe('which way round somebody walks', () => {
  it('is forward toward what they see, and backward away from it', () => {
    for (const way of [0, 0.8, -1.2]) expect(isBackwards(way, true), `${way}`).toBe(false)
    for (const way of [Math.PI, 2.2, -1.9]) expect(isBackwards(way, false), `${way}`).toBe(true)
  })

  it('turns the hips all the way toward the way, or away from it', () => {
    expect(hipsFor(0.7, false)).toBeCloseTo(0.7)
    expect(hipsFor(-LEFT, false)).toBeCloseTo(-LEFT)
    // Backward to the left: the hips look to the right.
    expect(hipsFor(LEFT, true)).toBeCloseTo(-LEFT)
    expect(hipsFor(-2.5, true)).toBeCloseTo(Math.PI - 2.5)
  })

  it('is forward for somebody who sets off to one side', () => {
    for (const way of [LEFT, -LEFT]) {
      const facing = walk(FACING_AHEAD, way, 1)
      expect(facing.backwards).toBe(false)
      expect(facing.turned).toBeCloseTo(way, 2)
    }
  })

  it('is backward for somebody who comes back the way they went, so that the hips stay where they are', () => {
    for (const way of [LEFT, -LEFT]) {
      const back = walk(walk(FACING_AHEAD, way, 1), -way, 1)
      expect(back.backwards).toBe(true)
      expect(back.turned).toBeCloseTo(way, 2)
      // And forward again on the way there once more.
      expect(walk(back, way, 1).backwards).toBe(false)
    }
  })

  it('is forward again for whoever has stood in between', () => {
    const rested = walk(walk(walk(FACING_AHEAD, LEFT, 1), -LEFT, 1), null, 1)
    expect(rested.backwards).toBe(false)
    expect(rested.turned).toBeCloseTo(0, 2)
    expect(walk(rested, -LEFT, 1).backwards).toBe(false)
  })

  it('is decided by the foot that is ahead for somebody who walked back and turns to the side: nothing has to cross', () => {
    const back = walk(FACING_AHEAD, Math.PI, 1)
    // With the foot of that side ahead they turn round and walk forward, with the other one they go on backward.
    expect(walk(back, LEFT, 1, 'left').backwards).toBe(false)
    expect(walk(back, LEFT, 1, 'right').backwards).toBe(true)
    expect(walk(back, -LEFT, 1, 'right').backwards).toBe(false)
    expect(walk(back, -LEFT, 1, 'left').backwards).toBe(true)
    // Whoever walked ahead goes on forward in any case.
    for (const ahead of SIDES) expect(walk(walk(FACING_AHEAD, 0, 1), LEFT, 1, ahead).backwards).toBe(false)
  })
})

describe('hips that turn', () => {
  it('get there in the same time at every picture rate, and never faster than people turn', () => {
    const after = (rate: number): number => {
      let off = Math.PI
      for (let n = 0; n < rate / 2; n++) off -= turnOf(off, 1 / rate)
      return off
    }
    expect(after(30)).toBeCloseTo(after(144), 1)
    expect(Math.abs(turnOf(Math.PI, STEP)) / STEP).toBeLessThan(13)
    // A small turn takes its time as well.
    expect(Math.abs(turnOf(0.2, STEP))).toBeLessThan(0.05)
  })
})
