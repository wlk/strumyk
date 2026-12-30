import { beforeAll, describe, expect, it, vi } from 'vitest'
import { distance } from '../src/core/math'
import { forestMark, readWalk, writeWalk, type SavedWalk } from '../src/game/savedWalk'
import { loadRapier } from '../src/physics/physicsWorld'
import { createLayout } from '../src/world/layout'
import { halfWidth, zAt } from '../src/world/stream'
import { UPROOTED } from '../src/world/uprooted'
import { layout, start, VIEW } from './savedWalks'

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
    expect(distance(back.things[0]!.position, walk.things[0]!.position)).toBeLessThan(0.001)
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
      { things: [], hand: { id: branch, slot: null } }, { things: [], pack: slots([rocks[0]]), hand: { id: rocks[0], slot: 1 } }, { hand: 3 }, { places: 'oaks' }, { rain: 'much' },
    ]
    for (const change of bad) expect(readWalk(JSON.stringify({ ...raw, ...change }), layout), JSON.stringify(change).slice(0, 80)).toBeNull()
    for (const nothing of [null, '', '[]', '{']) expect(readWalk(nothing, layout)).toBeNull()
  })

  it('may be from before rain stood on the ground', () => {
    expect(walk.rain).toBeGreaterThanOrEqual(0)
    const { rain: _, ...before } = JSON.parse(text) as Record<string, unknown>
    expect(readWalk(JSON.stringify(before), layout)!.rain).toBeNull()
    expect(readWalk(JSON.stringify({ ...before, rain: 1e6 }), layout)!.rain).toBeLessThan(5)
  })

  it('may be from before anybody counted the metres', () => {
    const { logged: _, ...before } = JSON.parse(text) as Record<string, unknown>
    // The clock of the forest is the best that is known of the time.
    expect(readWalk(JSON.stringify({ ...before, seconds: 321 }), layout)!.logged).toEqual({ seconds: 321, metres: 0 })
    for (const logged of [3, {}, { seconds: 'long', metres: 1 }, { seconds: 1, metres: null }]) {
      expect(readWalk(JSON.stringify({ ...before, logged }), layout), JSON.stringify(logged)).toBeNull()
    }
    expect(readWalk(JSON.stringify({ ...before, logged: { seconds: -5, metres: -1 } }), layout)!.logged).toEqual({ seconds: 0, metres: 0 })
  })

  it('wakes what lay on a bank that deep mud has worn down since, and nothing else', () => {
    const at = (fromWater: number) => ({ x: 82.4, y: 0, z: zAt(82.4, -(halfWidth(82.4) + fromWater)) })
    // On the mud, in the bed beside it, where the ground is what it was, and far from the water.
    const things = [0.9, -0.4, 3.6].map((fromWater, n) => ({ ...walk.things[n]!, position: at(fromWater), awake: false }))
    const now = writeWalk({ ...walk, things })
    const { ground: _, ...before } = JSON.parse(now) as Record<string, unknown>
    const awake = (saved: string) => readWalk(saved, layout)!.things.map((thing) => thing.awake)
    expect(awake(JSON.stringify(before))).toEqual([true, false, false])
    // A dam of stones on the mud stays as it is, also in walks from the time before trees left hollows.
    expect(awake(now)).toEqual([false, false, false])
    expect(awake(JSON.stringify({ ...before, ground: 1 }))).toEqual([false, false, false])
  })

  it('wakes what lay where a hollow is now, below a tree that was torn out', () => {
    const { foot, crown, radius } = UPROOTED.firstGiant
    const long = Math.hypot(foot[0] - crown[0], foot[1] - crown[1])
    const at = (radii: number) => ({ x: foot[0] + ((foot[0] - crown[0]) / long) * radii * radius, y: 0, z: foot[1] + ((foot[1] - crown[1]) / long) * radii * radius })
    const things = [0.5, 3].map((radii, n) => ({ ...walk.things[n]!, position: at(radii), awake: false }))
    const now = JSON.parse(writeWalk({ ...walk, things })) as Record<string, unknown>
    const awake = (saved: unknown) => readWalk(JSON.stringify(saved), layout)!.things.map((thing) => thing.awake)
    // Walks from the time when there was deep mud already, but no hollows.
    expect(awake({ ...now, ground: 1 })).toEqual([true, false])
    expect(awake(now)).toEqual([false, false])
  })

  it('knows its forest', () => {
    expect(forestMark(createLayout())).toBe(forestMark(layout))
    expect(forestMark(createLayout(8))).not.toBe(forestMark(layout))
  })
})
