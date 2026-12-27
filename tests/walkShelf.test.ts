import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_WALKS, WalkShelf, type ShelfStorage } from '../src/game/walkShelf'
import type { SavedWalk } from '../src/game/savedWalk'
import { createLayout } from '../src/world/layout'
import { START } from '../src/world/places'

const layout = createLayout()
const other = createLayout(8)

/** Storage with room for so many characters, like the one of a browser. */
const createStorage = (room = Infinity): ShelfStorage & { readonly data: Map<string, string> } => {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    removeItem: (key) => { data.delete(key) },
    setItem: (key, value) => {
      const used = [...data].reduce((sum, [name, text]) => sum + (name === key ? 0 : text.length), 0)
      if (used + value.length > room) throw new Error('QuotaExceededError')
      data.set(key, value)
    },
  }
}

const walkAt = (x: number, seconds = 60): SavedWalk => ({
  seconds, player: { x, y: 0, z: 0, yaw: 1, pitch: 0, crouching: false }, soil: [], water: [], things: [], pack: { slots: Array.from({ length: 8 }, () => null), soil: 0 },
  hand: null, shovelSpot: 1, places: [], sights: [],
})

let storage: ReturnType<typeof createStorage>
let clock = 0
/** What the page does after a reload. */
const load = (forest = layout): WalkShelf => new WalkShelf(storage, forest, () => clock)
const places = (shelf: WalkShelf): readonly string[] => shelf.walks.map(({ place }) => place)

beforeEach(() => {
  storage = createStorage()
  clock = 1000
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('the shelf with saved walks', () => {
  it('is empty at first', () => {
    const shelf = load()
    expect(shelf.open()).toEqual({ walk: null, start: 'new' })
    expect(shelf.walks).toEqual([])
  })

  it('goes on with the last walk after a reload', () => {
    const shelf = load()
    shelf.open()
    expect(shelf.save(walkAt(START.x))).toBe('saved')
    clock = 5000
    expect(shelf.save(walkAt(130, 90))).toBe('saved')
    const next = load()
    expect(next.open()).toEqual({ walk: walkAt(130, 90), start: 'resumed' })
    expect(next.walks).toEqual([{ id: 1, savedAt: 5000, seconds: 90, place: 'pond', isCurrent: true, fits: true }])
  })

  it('keeps a walk when a new one begins, and can go back to it', () => {
    const first = load()
    first.open()
    first.save(walkAt(130))
    first.beginNew()
    const second = load()
    expect(second.open().start).toBe('new')
    clock = 2000
    second.save(walkAt(START.x))
    expect(places(second)).toEqual(['ravine', 'pond'])
    second.choose(1)
    const third = load()
    expect(third.open().walk).toEqual(walkAt(130))
    expect(third.walks.find(({ isCurrent }) => isCurrent)?.id).toBe(1)
  })

  it('a copy stays as it is while the walk goes on', () => {
    const shelf = load()
    shelf.open()
    shelf.save(walkAt(130))
    expect(shelf.copy()).toBe(true)
    clock = 2000
    shelf.save(walkAt(START.x))
    expect(places(shelf)).toEqual(['ravine', 'pond'])
    const copy = shelf.walks.find(({ isCurrent }) => !isCurrent)!
    shelf.choose(copy.id)
    expect(load().open().walk).toEqual(walkAt(130))
  })

  it('deleting the present walk gives a fresh start, deleting another one does not', () => {
    const shelf = load()
    shelf.open()
    shelf.save(walkAt(130))
    shelf.copy()
    shelf.remove(2)
    expect(load().open().start).toBe('resumed')
    shelf.remove(1)
    expect(load().open()).toEqual({ walk: null, start: 'new' })
    expect([...storage.data.keys()].filter((key) => key.includes('walk.'))).toEqual([])
  })

  it('all walks can be deleted at once', () => {
    const shelf = load()
    shelf.open()
    shelf.save(walkAt(130))
    shelf.copy()
    storage.setItem('strumyk.settings.v1', '{}')
    shelf.clear()
    expect(load().walks).toEqual([])
    expect(load().open().start).toBe('new')
    expect([...storage.data.keys()].filter((key) => key.includes('walk.'))).toEqual([])
    expect(storage.getItem('strumyk.settings.v1')).toBe('{}')
  })

  it('two open pages do not write into the walk of the other', () => {
    const one = load()
    one.open()
    one.save(walkAt(130))
    one.copy()
    one.choose(2)
    const two = load()
    two.open()
    two.save(walkAt(START.x))
    one.save(walkAt(630))
    two.save(walkAt(START.x))
    expect([...places(two)].sort()).toEqual(['lake', 'ravine'])
  })

  it('an old page does not write over a walk that went on in another one', () => {
    const old = load()
    old.open()
    old.save(walkAt(START.x))
    expect(old.wentElsewhere).toBe(false)
    clock = 2000
    const next = load()
    next.open()
    next.save(walkAt(630))
    clock = 3000
    expect(old.save(walkAt(START.x))).toBe('elsewhere')
    expect(old.wentElsewhere).toBe(true)
    expect(old.save(walkAt(START.x)), 'and never again').toBe('elsewhere')
    // "Start again" in the old page would delete the walk of the other one.
    expect(old.walks).toMatchObject([{ place: 'lake', isCurrent: false }])
    expect(next.save(walkAt(630))).toBe('saved')
    expect(load().open().walk).toEqual(walkAt(630))
  })

  it('an old page does not bring back a deleted walk, nor write into the one that came after it', () => {
    const old = load()
    old.open()
    old.save(walkAt(130))
    const next = load()
    next.open()
    next.clear()
    expect(old.save(walkAt(130))).toBe('elsewhere')
    expect(load().walks).toEqual([])
    const fresh = load()
    fresh.open()
    fresh.save(walkAt(START.x))
    expect(fresh.walks).toMatchObject([{ id: 2, place: 'ravine' }])
    expect(old.save(walkAt(130))).toBe('elsewhere')
    expect(load().open().walk).toEqual(walkAt(START.x))
  })

  it('has a limit for new walks and copies, but never leaves the present walk unsaved', () => {
    const shelf = load()
    shelf.open()
    shelf.save(walkAt(130))
    while (!shelf.isFull) expect(shelf.copy()).toBe(true)
    expect(shelf.walks).toHaveLength(MAX_WALKS)
    expect(shelf.copy()).toBe(false)
    const late = load(other)
    expect(late.open().start).toBe('changedForest')
    expect(late.save(walkAt(START.x))).toBe('saved')
  })
})

describe('when saving or reading fails', () => {
  it('a walk through another forest is kept but not continued', () => {
    const shelf = load()
    shelf.open()
    shelf.save(walkAt(130))
    const next = load(other)
    expect(next.open()).toEqual({ walk: null, start: 'changedForest' })
    expect(next.walks).toMatchObject([{ place: 'pond', fits: false, isCurrent: false }])
    next.save(walkAt(START.x))
    expect(next.walks).toHaveLength(2)
  })

  it('broken data starts a new walk', () => {
    const shelf = load()
    shelf.open()
    shelf.save(walkAt(130))
    for (const text of ['{', 'null', '{"seconds":1}']) {
      storage.setItem('strumyk.walk.v1.1', text)
      const next = load()
      expect(next.open()).toEqual({ walk: null, start: 'unreadable' })
      next.choose(1)
    }
    expect(shelf.canGoOn(1)).toBe(false)
    storage.setItem('strumyk.walks.v1', '[[')
    expect(load().open()).toEqual({ walk: null, start: 'new' })
  })

  it('a walk that stopped at a place of another version stays in the list', () => {
    const shelf = load()
    shelf.open()
    shelf.save(walkAt(130))
    expect(shelf.canGoOn(1)).toBe(true)
    storage.setItem('strumyk.walks.v1', storage.getItem('strumyk.walks.v1')!.replace('"pond"', '"castle"'))
    expect(places(load())).toEqual(['castle'])
  })

  it('a full storage is reported, and the last save stays', () => {
    storage = createStorage(520)
    const shelf = load()
    shelf.open()
    expect(shelf.save(walkAt(130))).toBe('saved')
    expect(shelf.copy()).toBe(false)
    expect(shelf.save({ ...walkAt(START.x), places: ['x'.repeat(900)] })).toBe('failed')
    expect(load().open().walk).toEqual(walkAt(130))
    expect(shelf.walks).toHaveLength(1)
  })

  it('without storage the game is played as before', () => {
    const shelf = new WalkShelf(null, layout)
    expect(shelf.canSave).toBe(false)
    expect(shelf.open().start).toBe('new')
    expect(shelf.save(walkAt(130))).toBe('failed')
    expect(shelf.walks).toEqual([])
  })
})
