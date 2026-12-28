import { describe, expect, it } from 'vitest'
import { frogsIn } from '../src/config/frogs'
import type { Season } from '../src/config/settings'
import { createRandom } from '../src/core/random'
import type { Walker } from '../src/sim/frogs/alarm'
import { FrogChorus, type Singer } from '../src/sim/frogs/chorus'
import { extentOf, placeAt } from '../src/world/places'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { gap, lifeIn, STEP, walkerAt } from './frogPond'

interface Heard { readonly time: number; readonly x: number; readonly z: number }
type Where = (time: number) => Walker
const chorusIn = (season: Season, seed = 1): FrogChorus => {
  const chorus = new FrogChorus(createRandom(seed))
  chorus.configure(frogsIn({ season, weather: 'overcast' }))
  return chorus
}
/** What somebody hears, who is the only one there. */
const listen = (chorus: FrogChorus, seconds: number, where: Where): readonly Heard[] => {
  const heard: Heard[] = []
  for (let time = 0; time < seconds; time += STEP) {
    const walker = where(time)
    for (const { x, z } of chorus.step(STEP, walker, [walker])) heard.push({ time, x, z })
  }
  return heard
}
const POND_X = (() => { const [from, to] = extentOf('pond'); return (from + to) / 2 })()
const beside = (x: number, metres: number): { readonly x: number; readonly z: number } => ({ x, z: zAt(x, halfWidth(x) + metres) })
/** Up and down beside the pond. */
const strolling: Where = (time) => {
  const { x, z } = beside(POND_X + Math.sin(time * 0.2) * 10, 1)
  return walkerAt(x, z, { speed: 2.1 })
}
const standing: Where = () => { const { x, z } = beside(POND_X, 1.5); return walkerAt(x, z) }

describe('where they sing', () => {
  const placesIn = (season: Season): ReadonlySet<string> => new Set(chorusIn(season).singers.map(({ x }) => placeAt(x)))

  it('brown frogs in spring at the ponds, the lake and in the fen, green ones in summer where the water is wide', () => {
    expect(placesIn('spring')).toEqual(new Set(['brook', 'beaverPond', 'pond', 'lake']))
    expect(placesIn('summer')).toEqual(new Set(['beaverPond', 'pond', 'lake']))
    expect(chorusIn('autumn').singers).toEqual([])
    expect(chorusIn('winter').singers).toEqual([])
  })

  it('at the edge of the water', () => {
    for (const { x, z } of chorusIn('spring').singers) expect(Math.abs(Math.abs(streamDistance(x, z)) - halfWidth(x))).toBeLessThan(1.6)
  })
})

describe('a chorus', () => {
  it('is heard from afar, softly bubbling, but never as one noise', () => {
    const { x, z } = beside(POND_X - 40, 1)
    const heard = listen(chorusIn('spring'), 300, () => walkerAt(x, z))
    expect(heard.length).toBeGreaterThan(40)
    expect(heard.length).toBeLessThan(300)
    expect(new Set(heard.map((one) => one.x)).size).toBeGreaterThan(3)
  })

  it('breathes: now and then all of them pause', () => {
    const { x, z } = beside(POND_X - 30, 1)
    const heard = listen(chorusIn('spring', 3), 400, () => walkerAt(x, z))
    const pauses = heard.slice(1).map(({ time }, n) => time - heard[n]!.time)
    expect(Math.max(...pauses)).toBeGreaterThan(5)
    expect(pauses.filter((seconds) => seconds < 2).length).toBeGreaterThan(pauses.length / 2)
  })

  it('falls silent around somebody who walks there', () => {
    const near = listen(chorusIn('spring'), 120, strolling).filter(({ time, x, z }) => gap({ x, z }, strolling(time)) < 8)
    expect(near).toEqual([])
  })

  it('begins again one by one after somebody has stood still for a while', () => {
    const chorus = chorusIn('spring')
    listen(chorus, 10, strolling)
    const heard = listen(chorus, 240, standing).filter((one) => gap(one, standing(0)) < 9)
    expect(heard[0]!.time).toBeGreaterThan(8)
    expect(heard[0]!.time).toBeLessThan(100)
    // Not all of them at once.
    const firsts = [...new Set(heard.map(({ x }) => x))].map((x) => heard.find((one) => one.x === x)!.time)
    expect(firsts.length).toBeGreaterThan(1)
    expect(Math.max(...firsts) - Math.min(...firsts)).toBeGreaterThan(3)
  })

  it('a stone in the water silences those around it', () => {
    const chorus = chorusIn('spring')
    listen(chorus, 120, standing)
    const { x, z } = standing(0)
    chorus.startle(x, z, 40)
    expect(listen(chorus, 8, standing).filter((one) => gap(one, standing(0)) < 20)).toEqual([])
    expect(listen(chorus, 200, standing).length).toBeGreaterThan(20)
  })

  it('goes on like this for everybody who has the same numbers', () => {
    const story = (seed: number): string => listen(chorusIn('summer', seed), 90, standing).map(({ time, x }) => `${time.toFixed(2)} ${x.toFixed(2)}`).join()
    expect(story(2)).toBe(story(2))
    expect(story(2)).not.toBe(story(3))
  })

  it('has more to say in the rain', () => {
    expect(lifeIn('spring', 'rain').calls).toBeGreaterThan(lifeIn('spring', 'clear').calls)
  })

  it('costs next to nothing', () => {
    const chorus = chorusIn('spring')
    const [ear, walkers] = [{ x: POND_X, z: 0 }, [walkerAt(POND_X, 4)]]
    const start = performance.now()
    for (let n = 0; n < 6000; n++) chorus.step(STEP, ear, walkers)
    expect((performance.now() - start) / 6000).toBeLessThan(0.02)
  })

  it('knows its singers by their places', () => {
    const { singers }: { readonly singers: readonly Singer[] } = chorusIn('spring')
    expect(new Set(singers.map(({ x, z }) => `${x} ${z}`)).size).toBe(singers.length)
  })
})
