import { describe, expect, it } from 'vitest'
import { between, createRandom } from '../src/core/random'
import { Blockage, type BlockedCell } from '../src/sim/blockage'
import { updateFaces, updateFacesAlong, type WaterBody } from '../src/sim/faces'

const NZ = 400
const DT = 1 / 60

/** One column of a wild stream: steps in the bed, dry places, films, deep pools, and stones in the way. */
const column = (seed: number) => {
  const random = createRandom(seed)
  const cells = Array.from({ length: NZ }, () => ({ bed: between(random, 0, 0.4), depth: random() < 0.25 ? 0 : random() < 0.1 ? 0.0005 : random() ** 3 * 1.6 }))
  const blockage = new Blockage(NZ, NZ, 1)
  const stones = cells.flatMap((_, k): readonly BlockedCell[] => (random() < 0.3 ? [[0, k, 0, between(random, 0.05, 0.6), between(random, 0.3, 1)]] : []))
  blockage.place([{ cells: stones, solidity: 1 }])
  for (let n = 0; n < 200; n++) blockage.relax(0.2)
  const body: WaterBody = { bed: Float32Array.from(cells, ({ bed }) => bed), depth: Float32Array.from(cells, ({ depth }) => depth), blockage, cell: 0.1, manning2: 0.0016 }
  /** Discharges across the faces between the cells; the outermost ones are closed. */
  const old = Float32Array.from({ length: NZ + 1 }, (_, n) => (n === 0 || n === NZ ? 0 : between(random, -0.4, 0.4)))
  return { body, old }
}

describe('the two ways to work out discharges', () => {
  it('give the same, bit for bit, whether the water had its turn in the last step or some steps ago', () => {
    for (let seed = 1; seed <= 40; seed++) for (const steps of [1, 4]) {
      const { body, old } = column(seed)
      const [across, along] = [new Float32Array(NZ + 1), new Float32Array(NZ + 1)]
      const count = NZ - 1
      const stirs = [
        updateFaces(body, { count, q: across, at: 1, a: 0, b: 1, old, oldAt: 1, left: old, leftAt: 0, right: old, rightAt: 2 }, DT, steps),
        updateFacesAlong(body, { count, q: along, at: 1, b: 1, old, oldAt: 1 }, DT, steps),
      ]
      expect([...along]).toEqual([...across])
      expect(stirs[1]).toBe(stirs[0])
      expect(across.some((q) => Math.abs(q) > 0.05)).toBe(true)
    }
  })

  it('tell water that stirs from water that does not', () => {
    const { body } = column(1)
    const level = 0.6
    const still: WaterBody = { ...body, blockage: new Blockage(NZ, NZ, 1), depth: body.bed.map((bed) => level - bed) }
    const row = { count: NZ - 1, q: new Float32Array(NZ + 1), at: 1, b: 1, old: new Float32Array(NZ + 1), oldAt: 1 }
    expect(updateFacesAlong(still, row, DT, 1)).toBe(false)
    still.depth[200]! += 0.01
    expect(updateFacesAlong(still, row, DT, 1)).toBe(true)
  })

  it('see that water stirs also where it has just run dry', () => {
    const { body } = column(1)
    const dry: WaterBody = { ...body, depth: new Float32Array(NZ) }
    const old = new Float32Array(NZ + 1)
    const row = { count: NZ - 1, q: new Float32Array(NZ + 1), at: 1, b: 1, old, oldAt: 1 }
    expect(updateFacesAlong(dry, row, DT, 1)).toBe(false)
    old[50] = 0.02
    expect(updateFacesAlong(dry, row, DT, 1)).toBe(true)
  })
})
