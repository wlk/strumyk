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

describe('a walk in the room of others', () => {
  const ROOM = 'fast-spring-duck'
  const text = (id: number): string | undefined => storage.data.get(`strumyk.walk.v1.${id}`)
  /** A page that was loaded with the address of a room in which others walk already, once their forest has come. */
  const visit = (room = ROOM): WalkShelf => {
    const shelf = load()
    expect(shelf.open(room)).toEqual({ walk: null, start: 'new' })
    shelf.walkIn(room)
    return shelf
  }
  /** The player's own walk, saved before they went anywhere. */
  const ownWalk = (): string => {
    const shelf = load()
    shelf.open()
    shelf.save(walkAt(START.x, 300))
    return text(1)!
  }

  it('begins untouched, leaves the own walk as it is, and is saved as a walk of its own', () => {
    const own = ownWalk()
    const shelf = visit()
    clock = 2000
    expect(shelf.save(walkAt(130))).toBe('saved')
    expect(shelf.walks.map(({ id, isCurrent }) => [id, isCurrent])).toEqual([[2, true], [1, false]])
    expect(text(1)).toBe(own)
    expect(load().canGoOn(1)).toBe(true)
  })

  it('is not saved before the others have told what their forest is like', () => {
    const own = ownWalk()
    const before = new Map(storage.data)
    const shelf = load()
    shelf.open(ROOM)
    expect(shelf.save(walkAt(130))).toBe('away')
    // Alone again without ever having arrived: the forest is still nobody's walk.
    shelf.walkIn(null)
    expect(shelf.save(walkAt(130))).toBe('away')
    expect(storage.data).toEqual(before)
    expect(text(1)).toBe(own)
  })

  it('goes on in the walk of that room when the player comes back into it', () => {
    ownWalk()
    visit().save(walkAt(130))
    clock = 3000
    const back = visit()
    expect(back.save(walkAt(200, 500))).toBe('saved')
    expect(back.walks.map(({ id, seconds }) => [id, seconds])).toEqual([[2, 500], [1, 300]])
  })

  it('goes on in the walk of that room also when another walk went on in between', () => {
    ownWalk()
    visit().save(walkAt(130))
    const between = load()
    between.choose(1)
    clock = 3000
    const back = visit()
    expect(back.save(walkAt(200, 500))).toBe('saved')
    expect(back.walks.map(({ id, seconds, isCurrent }) => [id, seconds, isCurrent])).toEqual([[2, 500, true], [1, 300, false]])
  })

  it('remembers the places, the sights and the time of the walk in that room, and of no other', () => {
    ownWalk()
    expect(load().remembered).toBeNull()
    visit().save({ ...walkAt(130, 4000), places: ['pond', 'mill'], sights: ['tower'] })
    const back = load()
    back.open(ROOM)
    expect(back.remembered).toEqual({ seconds: 4000, places: ['pond', 'mill'], sights: ['tower'] })
    const elsewhere = load()
    elsewhere.open('slow-moon-frog')
    expect(elsewhere.remembered).toBeNull()
  })

  it('begins a walk of its own if another page went on with the walk of the room in the meantime', () => {
    visit().save(walkAt(130))
    const back = load()
    back.open(ROOM)
    // The same room in a second tab, a moment earlier.
    clock = 3000
    visit().save(walkAt(140))
    const kept = text(1)
    back.walkIn(ROOM)
    clock = 4000
    expect(back.save(walkAt(150))).toBe('saved')
    expect(text(1)).toBe(kept)
    expect(back.walks.map(({ id }) => id)).toEqual([2, 1])
  })

  it('is another walk in another room', () => {
    visit().save(walkAt(130))
    visit('slow-moon-frog').save(walkAt(200))
    expect(load().walks.map(({ id }) => id).sort()).toEqual([1, 2])
  })

  it('is the walk of the one who opened the room: after loading the page again they go on in it, also with others there', () => {
    const host = load()
    host.open()
    host.walkIn(ROOM)
    host.save(walkAt(START.x))
    clock = 4000
    const again = visit()
    expect(again.save(walkAt(130, 700))).toBe('saved')
    expect(again.walks.map(({ id, seconds }) => [id, seconds])).toEqual([[1, 700]])
  })

  it('belongs to the player alone once it went on outside the room, and a later visit does not touch it', () => {
    visit().save(walkAt(130))
    const alone = load()
    expect(alone.open().start).toBe('resumed')
    alone.save(walkAt(140, 900))
    const kept = text(1)
    clock = 5000
    visit().save(walkAt(150))
    expect(text(1)).toBe(kept)
    expect(load().walks.map(({ id }) => id)).toEqual([2, 1])
  })

  it('stays the walk of the room after leaving it by a button only until it is saved alone', () => {
    const shelf = visit()
    shelf.save(walkAt(130))
    shelf.walkIn(null)
    shelf.save(walkAt(135))
    visit().save(walkAt(150))
    expect(load().walks).toHaveLength(2)
  })

  it('has a copy that belongs to no room', () => {
    const shelf = visit()
    shelf.save(walkAt(130))
    expect(shelf.copy()).toBe(true)
    // The copy becomes the walk that goes on. Coming back into the room goes on in the walk of the room, not in the copy.
    shelf.choose(2)
    const kept = text(2)
    clock = 6000
    visit().save(walkAt(150, 800))
    expect(text(2)).toBe(kept)
    expect(load().walks.map(({ id, seconds }) => [id, seconds])).toEqual([[1, 800], [2, 60]])
  })

  it('begins anew in the room if the forest has changed since', () => {
    visit().save(walkAt(130))
    const shelf = load(other)
    shelf.open(ROOM)
    shelf.walkIn(ROOM)
    shelf.save(walkAt(150))
    expect(shelf.walks.map(({ id, fits }) => [id, fits])).toEqual([[1, false], [2, true]])
  })
})
