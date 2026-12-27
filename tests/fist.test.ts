import { describe, expect, it } from 'vitest'
import { length, lerp3, sub, type Vec3 } from '../src/core/math'
import { boneEnd, fingerJoints, LOOSE_FIST, RELAXED, type FingerBends } from '../src/player/handPose'
import { HAND, SIDES, type Side } from '../src/player/skeleton'

/** Leather gives way this far where two fingers press on each other, metres. */
const SOFT = 0.003
/** Points along the bones of a finger. The root of the thumb is left out: it is part of the hand. */
const bones = (side: Side, n: number, bends: FingerBends): readonly Vec3[] => fingerJoints(side, n, bends[n]!).flatMap((joint, i) => {
  if (n === 0 && i === 0) return []
  const end = boneEnd(side, n, i, joint)
  return Array.from({ length: 9 }, (_, part) => lerp3(joint.position, end, part / 8))
})
/** Free way between the thumb and another finger, metres: below 0 they are in each other. */
const besideThumb = (side: Side, n: number, bends: FingerBends): number => {
  const [thumb, finger] = [bones(side, 0, bends), bones(side, n, bends)]
  return Math.min(...thumb.flatMap((a) => finger.map((b) => length(sub(a, b))))) - HAND[0]!.radius - HAND[n]!.radius
}

describe('hands that hold nothing', () => {
  it.each([['relaxed', RELAXED], ['a loose fist', LOOSE_FIST]] as const)('%s: the thumb does not go through the fingers', (_, bends) => {
    for (const side of SIDES) for (const n of [1, 2, 3, 4]) expect(besideThumb(side, n, bends), `${side}, finger ${n}`).toBeGreaterThan(-SOFT)
  })

  it('the thumb of a loose fist lies on the first finger', () => {
    for (const side of SIDES) expect(besideThumb(side, 1, LOOSE_FIST)).toBeLessThan(SOFT)
  })
})
