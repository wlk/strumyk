import { describe, expect, it } from 'vitest'
import { inLanes } from '../src/core/lanes'

const pause = (): Promise<void> => new Promise((done) => { setTimeout(done, 1) })

describe('work in lanes', () => {
  it('does everything once, with its number, and begins it in order', async () => {
    const done: (readonly [string, number])[] = []
    await inLanes(['a', 'b', 'c', 'd', 'e'], 2, async (item, index) => { done.push([item, index]); await pause() })
    expect(done).toEqual([['a', 0], ['b', 1], ['c', 2], ['d', 3], ['e', 4]])
  })

  it('never does more at a time than there are lanes, and uses all of them', async () => {
    let [now, most] = [0, 0]
    await inLanes(Array.from({ length: 20 }, (_, n) => n), 3, async () => {
      now++
      most = Math.max(most, now)
      await pause()
      now--
    })
    expect([now, most]).toEqual([0, 3])
  })

  it('needs nothing to do', async () => {
    await expect(inLanes([], 4, () => Promise.reject(new Error('never')))).resolves.toBeUndefined()
  })

  it('fails with what went wrong, and begins nothing new then', async () => {
    const begun: number[] = []
    const work = inLanes([0, 1, 2, 3, 4, 5, 6, 7], 2, async (n) => {
      begun.push(n)
      await pause()
      if (n === 2) throw new Error('no picture')
    })
    await expect(work).rejects.toThrow('no picture')
    await pause()
    await pause()
    expect(begun.length).toBeLessThan(5)
  })
})
