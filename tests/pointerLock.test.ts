import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PointerLock } from '../src/game/shell/pointerLock'

/** A page whose browser takes its time: it captures the mouse, or gives it back, only when `answers` is called. */
class SlowPage extends EventTarget {
  pointerLockElement: unknown = null
  private wanted: unknown = null
  readonly exitPointerLock = vi.fn(() => { this.wanted = null })
  readonly canvas = { requestPointerLock: vi.fn(() => { this.wanted = this.canvas; return Promise.resolve() }) }

  answers(): void {
    if (this.pointerLockElement === this.wanted) return
    this.pointerLockElement = this.wanted
    this.dispatchEvent(new Event('pointerlockchange'))
  }
  /** The player presses Escape: the browser gives the mouse back without asking the game. */
  escape(): void {
    this.wanted = null
    this.answers()
  }
}

describe('the captured mouse', () => {
  let page: SlowPage
  let isPlaying: boolean
  const lost = vi.fn()
  let pointer: PointerLock

  beforeEach(() => {
    page = new SlowPage()
    vi.stubGlobal('document', page)
    isPlaying = true
    lost.mockClear()
    pointer = new PointerLock(page.canvas as unknown as HTMLCanvasElement, () => isPlaying, lost)
    pointer.capture()
    page.answers()
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('opens the settings when the player gives it back', () => {
    page.escape()
    expect(lost).toHaveBeenCalledOnce()
  })

  it('is given back when a panel opens, and that is no reason for another one', () => {
    isPlaying = false
    pointer.letGo()
    page.answers()
    expect(page.pointerLockElement).toBeNull()
    isPlaying = true
    pointer.capture()
    page.answers()
    expect(page.pointerLockElement).toBe(page.canvas)
    expect(lost).not.toHaveBeenCalled()
  })

  it('is captured again if somebody goes on before the browser has given it back, and the settings stay closed', () => {
    isPlaying = false
    pointer.letGo()
    isPlaying = true
    pointer.capture()
    page.answers()
    expect(lost).not.toHaveBeenCalled()
    page.answers()
    expect(page.pointerLockElement).toBe(page.canvas)
    // And from now on Escape means what it always does.
    page.escape()
    expect(lost).toHaveBeenCalledOnce()
  })

  it('is given back at once if it comes only after a panel has opened', () => {
    page.escape()
    lost.mockClear()
    pointer.capture()
    isPlaying = false
    page.answers()
    page.answers()
    expect(page.pointerLockElement).toBeNull()
    expect(lost).not.toHaveBeenCalled()
  })
})
