import { describe, expect, it } from 'vitest'
import { Upkeep, type Chore } from '../src/render/upkeep'

type Moment = Parameters<Upkeep['next']>[0]
const SUNNY: Moment = { arrived: false, sunny: true, farShows: true, outrun: 0, mirrorAge: 1 }

/** What so many pictures bring up to date, after the first two of a place. */
const pictures = (count: number, moment: Partial<Moment> = {}, outrunAt: (n: number) => number = () => 0): readonly (readonly Chore[])[] => {
  const upkeep = new Upkeep()
  upkeep.next({ ...SUNNY, ...moment, arrived: true })
  upkeep.next({ ...SUNNY, ...moment })
  return Array.from({ length: count }, (_, n) => upkeep.next({ ...SUNNY, ...moment, outrun: outrunAt(n) }))
}
const times = (chores: readonly (readonly Chore[])[], chore: Chore): number => chores.flat().filter((one) => one === chore).length

describe('what is brought up to date beside the picture itself', () => {
  it('never takes the time of two in one picture', () => {
    for (const chores of pictures(400, {}, (n) => (n * 0.1) % 7)) expect(chores.length).toBeLessThanOrEqual(1)
  })

  it('gives the water a new mirror image in every other picture', () => {
    expect(times(pictures(100), 'mirror')).toBe(50)
    expect(times(pictures(100, { sunny: false }), 'mirror')).toBe(50)
  })

  it('leaves a mirror image alone for longer that still suits the eyes, but not for ever: trees sway in it', () => {
    expect(times(pictures(100, { mirrorAge: 0.1 }), 'mirror')).toBe(25)
    expect(times(pictures(100, { mirrorAge: 0.1 }), 'near')).toBe(times(pictures(100), 'near'))
  })

  it('draws shadows close by in nearly every other picture, and those far away when the eyes have moved on or now and then', () => {
    const [resting, moving] = [pictures(360), pictures(360, {}, () => 9)]
    expect(times(resting, 'near')).toBeGreaterThan(170)
    expect(times(resting, 'far')).toBeGreaterThanOrEqual(3)
    expect(times(moving, 'far')).toBeGreaterThan(times(resting, 'far'))
    // Even for eyes that are faster than any other, those close by have their turn.
    expect(times(moving, 'near')).toBeGreaterThan(80)
  })

  it('draws hardly any shadows without sun, and none far away where nobody would see them', () => {
    const [dull, hazy] = [pictures(600, { sunny: false, farShows: false }), pictures(600, { farShows: false })]
    expect(times(dull, 'near')).toBeLessThanOrEqual(6)
    expect(times(dull, 'far') + times(hazy, 'far')).toBe(0)
  })

  it('brings everything up to date at once where somebody arrives, within two pictures', () => {
    const upkeep = new Upkeep()
    for (let n = 0; n < 7; n++) upkeep.next(SUNNY)
    const both = [upkeep.next({ ...SUNNY, arrived: true }), upkeep.next(SUNNY)]
    expect(new Set(both.flat())).toEqual(new Set(['mirror', 'near', 'far']))
  })
})
