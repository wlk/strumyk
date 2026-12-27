import { beforeAll, describe, expect, it, vi } from 'vitest'
import { forestMark, readWalk, writeWalk, type SavedWalk } from '../src/game/savedWalk'
import { loadRapier } from '../src/physics/physicsWorld'
import { createLayout } from '../src/world/layout'
import { apart, layout, start, VIEW } from './savedWalks'

describe('the text of a saved walk', () => {
  let walk: SavedWalk
  let text: string
  beforeAll(async () => {
    await loadRapier()
    walk = start().remember(VIEW)
    text = writeWalk(walk)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  }, 60_000)

  it('is read as it was written', () => {
    const back = readWalk(text, layout)!
    expect({ ...back, things: [] }).toEqual({ ...walk, things: [] })
    expect(back.things).toHaveLength(walk.things.length)
    expect(apart(back.things[0]!.position, walk.things[0]!.position)).toBeLessThan(0.001)
  })

  it('is refused if anything in it cannot be right', () => {
    const raw = JSON.parse(text) as Record<string, unknown>
    const rows = raw.things as readonly (readonly number[])[]
    const slots = (first: unknown) => ({ slots: [first, ...Array.from({ length: 7 }, () => null)], soil: 0 })
    const branch = layout.items.find(({ kind }) => kind === 'branch')!.id
    const rocks = layout.items.filter(({ kind }) => kind === 'rock').map(({ id }) => id)
    const bad: Readonly<Record<string, unknown>>[] = [
      { player: null }, { player: { ...(raw.player as object), x: null } }, { seconds: 'long' }, { things: {} }, { things: [[1, 2]] }, { things: [[99_999, ...rows[0]!.slice(1)]] },
      { things: [rows[0], rows[0]] }, { things: [[rows[0]![0], 1e6, ...rows[0]!.slice(2)]] }, { soil: [[-1, 5]] }, { soil: [[5, 1e9]] }, { water: [[1e9, 5]] }, { shovelSpot: 99 },
      { pack: null }, { pack: { slots: [], soil: 0 } }, { things: [], pack: slots([branch]) }, { things: [], pack: slots(rocks.slice(0, 5)) }, { things: [], pack: slots([]) },
      { things: [], hand: { id: branch, slot: null } }, { things: [], pack: slots([rocks[0]]), hand: { id: rocks[0], slot: 1 } }, { hand: 3 }, { places: 'oaks' },
    ]
    for (const change of bad) expect(readWalk(JSON.stringify({ ...raw, ...change }), layout), JSON.stringify(change).slice(0, 80)).toBeNull()
    for (const nothing of [null, '', '[]', '{']) expect(readWalk(nothing, layout)).toBeNull()
  })

  it('knows its forest', () => {
    expect(forestMark(createLayout())).toBe(forestMark(layout))
    expect(forestMark(createLayout(8))).not.toBe(forestMark(layout))
  })
})
