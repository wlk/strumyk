import { describe, expect, it } from 'vitest'
import { addSoil, BACKPACK, countOf, EMPTY_BACKPACK, stow, takeFrom, takeSoil, weightOf, without, type Stowable } from '../src/player/backpack'

const rock = (id: number, mass = 3): Stowable => ({ id, kind: 'rock', mass })
const stick = (id: number): Stowable => ({ id, kind: 'stick', mass: 0.3 })
const fill = (items: readonly Stowable[]) => items.reduce((pack, item) => stow(pack, item).pack, EMPTY_BACKPACK)

describe('backpack', () => {
  it('stacks things of the same kind and never changes the old pack', () => {
    const one = stow(EMPTY_BACKPACK, rock(1)).pack
    const two = stow(one, rock(2)).pack
    expect(EMPTY_BACKPACK.slots.every((s) => s === null)).toBe(true)
    expect(one.slots[0]!.items.map((i) => i.id)).toEqual([1])
    expect(two.slots.filter(Boolean)).toHaveLength(1)
    expect(countOf(two, 'rock')).toBe(2)
  })

  it('starts a new stack when one is full', () => {
    const pack = fill(Array.from({ length: BACKPACK.stack.rock + 1 }, (_, i) => rock(i, 0.5)))
    expect(pack.slots.filter(Boolean)).toHaveLength(2)
  })

  it('refuses branches, too much weight and a full pack, and says why', () => {
    expect(stow(EMPTY_BACKPACK, { id: 1, kind: 'branch', mass: 2 })).toMatchObject({ stowed: false, reason: 'tooLong' })
    const heavy = fill([rock(1, BACKPACK.maxWeight - 1)])
    expect(stow(heavy, rock(2, 5))).toMatchObject({ stowed: false, reason: 'tooHeavy', pack: heavy })
    const full = fill(Array.from({ length: BACKPACK.slots * BACKPACK.stack.stick }, (_, i) => ({ ...stick(i), mass: 0.01 })))
    expect(stow(full, stick(999))).toMatchObject({ stowed: false, reason: 'full' })
  })

  it('gives back the last thing put in and frees the slot', () => {
    const pack = fill([rock(1), rock(2), stick(3)])
    const first = takeFrom(pack, 0)
    expect(first.id).toBe(2)
    const second = takeFrom(first.pack, 0)
    expect(second.id).toBe(1)
    expect(second.pack.slots[0]).toBeNull()
    expect(takeFrom(second.pack, 0)).toEqual({ pack: second.pack, id: null })
    expect(countOf(second.pack, 'stick')).toBe(1)
  })

  it('does without a thing that never got there, wherever it was to be', () => {
    const pack = fill([rock(1), rock(2), stick(3)])
    expect(without(pack, 1).slots[0]!.items.map((i) => i.id)).toEqual([2])
    expect(without(pack, 3).slots[1]).toBeNull()
    expect(without(pack, 4)).toBe(pack)
    expect(pack.slots[0]!.items).toHaveLength(2)
  })

  it('puts a thing back where it came from if that slot has room', () => {
    const pack = fill([rock(1), stick(2)])
    expect(stow(pack, stick(3), 5)).toMatchObject({ stowed: true, slot: 5 })
    expect(stow(pack, stick(3), 0)).toMatchObject({ stowed: true, slot: 1 })
    expect(stow(pack, stick(3), 99)).toMatchObject({ stowed: true, slot: 1 })
  })

  it('weighs what is in it', () => {
    expect(weightOf(fill([rock(1, 3), rock(2, 4), stick(3)]))).toBeCloseTo(7.3)
  })

  it('carries a limited amount of soil', () => {
    const some = addSoil(EMPTY_BACKPACK, 0.02)
    expect(some.pack.soil).toBeCloseTo(0.02)
    expect(addSoil(EMPTY_BACKPACK, 99).pack.soil).toBe(BACKPACK.maxSoil)
    expect(takeSoil(some.pack, 0.5)).toMatchObject({ volume: 0.02, pack: { soil: 0 } })
  })
})
