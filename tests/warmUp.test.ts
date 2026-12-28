import { describe, expect, it } from 'vitest'
import { warmUp } from '../src/game/shell/warmUp'

/** How many pictures are drawn if each takes so many seconds, and everything is there after `needed` of them. */
const picturesUntil = async (needed: number, seconds: number): Promise<number> => {
  let pictures = 0
  await warmUp(async () => { pictures++ }, () => pictures >= needed, () => pictures * seconds * 1000)
  return pictures
}
const QUICK = 1 / 60
const SLOW = 6

describe('the pictures behind the loading screen', () => {
  it('are three when nothing else is missing', async () => {
    expect(await picturesUntil(0, QUICK)).toBe(3)
    expect(await picturesUntil(0, SLOW)).toBe(3)
  })

  it('go on until everything is there that the walk needs from the beginning', async () => {
    expect(await picturesUntil(40, QUICK)).toBe(40)
    expect(await picturesUntil(8, SLOW)).toBe(8)
  })

  it('do not hold up the walk for more than five seconds, whatever is still missing', async () => {
    expect((await picturesUntil(Infinity, QUICK) - 3) * QUICK).toBeCloseTo(5, 1)
  })

  it('are at least ten more on a computer that needs seconds for each: the walk would be no quicker', async () => {
    expect(await picturesUntil(Infinity, SLOW)).toBe(13)
  })
})
