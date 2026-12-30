import { afterEach, describe, expect, it, vi } from 'vitest'
import { hire } from '../src/render/hire'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a worker that takes work off the page', () => {
  it('is there where the browser has workers', () => {
    vi.stubGlobal('Worker', class {})
    expect(hire(() => new Worker('./work.js'))).toBeInstanceOf(Worker)
  })

  it('is not there without them, as in these tests', () => {
    const start = vi.fn()
    expect(hire(start)).toBeNull()
    expect(start).not.toHaveBeenCalled()
  })

  it('is not there if the browser refuses to start one: the page does the work itself then', () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.stubGlobal('Worker', class { constructor() { throw new Error('not on this page') } })
    expect(hire(() => new Worker('./work.js'))).toBeNull()
    expect(said).toHaveBeenCalledTimes(1)
  })
})
