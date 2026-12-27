import { describe, expect, it } from 'vitest'
import { LEAF_KINDS } from '../src/config/leafAtlas'
import { createRandom } from '../src/core/random'
import { DriftingLeaves } from '../src/sim/drift'
import { kindOf } from '../src/sim/leafKinds'

const ROLLS = 4000
/** Cells of the picture of all leaves that show beech, as in tools/leaf_cutouts.py. */
const BEECH = [0, 1, 2, 4, 5, 13]

describe('kinds of leaves', () => {
  const rolled = Array.from({ length: ROLLS }, (_, n) => kindOf(n / ROLLS))

  it('are all found on the ground, and no others', () => {
    expect(new Set(rolled)).toEqual(new Set(Array.from({ length: LEAF_KINDS }, (_, kind) => kind)))
  })

  it('are beech for the most part, as in the photos', () => {
    const beech = rolled.filter((kind) => BEECH.includes(kind)).length / ROLLS
    expect(beech).toBeGreaterThan(0.6)
    expect(beech).toBeLessThan(0.8)
  })

  it('all drift on the stream, and turn both ways', () => {
    const { poses } = new DriftingLeaves(400, () => ({ x: 0, z: 0 }), createRandom(3))
    expect(new Set(poses.map(({ variant }) => variant)).size).toBe(LEAF_KINDS)
    const turns = poses.map(({ spin }) => spin)
    expect(Math.abs(turns.reduce((sum, turn) => sum + turn, 0) / turns.length)).toBeLessThan(0.1)
    expect(Math.max(...turns)).toBeLessThan(1)
    expect(Math.min(...turns)).toBeGreaterThan(-1)
  })
})
