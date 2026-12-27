import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedWalk } from '../src/game/savedWalk'
import { WalkKeeper, type WalkTrouble } from '../src/game/walkKeeper'
import { WalkShelf } from '../src/game/walkShelf'
import { createLayout } from '../src/world/layout'
import { createStorage, walkAt } from './shelfStorage'

const layout = createLayout()
/** What the physics says when a browser has cut it off in the middle of a step. */
const CUT_OFF = 'recursive use of an object detected'

let storage: ReturnType<typeof createStorage>
let page: EventTarget
let tab: EventTarget & { hidden: boolean }
let troubles: readonly WalkTrouble[]

const keep = (remember: () => SavedWalk): WalkKeeper => {
  const shelf = new WalkShelf(storage, layout)
  shelf.open()
  return new WalkKeeper({ shelf, remember, onTrouble: (trouble) => { troubles = [...troubles, trouble] } })
}
/** Where the walk goes on after the next loading, metres along the stream. */
const savedAt = (): number | undefined => new WalkShelf(storage, layout).open().walk?.player.x
const hide = (): void => {
  tab.hidden = true
  tab.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  storage = createStorage()
  troubles = []
  page = new EventTarget()
  tab = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('document', tab)
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the walk is saved by itself', () => {
  it('while the page is open, and when it is hidden', () => {
    let x = 30
    keep(() => walkAt(x))
    vi.advanceTimersByTime(21_000)
    expect(savedAt()).toBe(30)
    x = 40
    hide()
    expect(savedAt()).toBe(40)
  })

  it('before a browser closes the page and cuts off the physics', () => {
    let isCut = false
    keep(() => {
      if (isCut) throw new Error(CUT_OFF)
      return walkAt(50)
    })
    page.dispatchEvent(new Event('beforeunload'))
    isCut = true
    page.dispatchEvent(new Event('pagehide'))
    hide()
    expect(savedAt()).toBe(50)
  })

  it('and an earlier one stays when the physics cannot be read any more, without telling the player that there is no room', () => {
    let isCut = false
    const keeper = keep(() => {
      if (isCut) throw new Error(CUT_OFF)
      return walkAt(60)
    })
    keeper.save()
    isCut = true
    hide()
    expect(savedAt()).toBe(60)
    expect(troubles).toEqual([])
    expect(console.warn).toHaveBeenCalled()
  })

  it('but not by a page in the background, which would write its old walk over the one of another tab', () => {
    let x = 30
    keep(() => walkAt(x))
    hide()
    x = 70
    page.dispatchEvent(new Event('beforeunload'))
    page.dispatchEvent(new Event('pagehide'))
    vi.advanceTimersByTime(60_000)
    expect(savedAt()).toBe(30)
  })
})
