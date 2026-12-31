import { beforeAll, describe, expect, it } from 'vitest'
import { visitsIn, type AnimalKind } from '../src/config/fauna'
import type { Season } from '../src/config/settings'
import { levelDistance, mean } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { Habitat } from '../src/sim/fauna/habitat'
import type { Animal } from '../src/sim/fauna/route'
import { isInSight } from '../src/sim/fauna/sight'
import { canSee, type Watcher } from '../src/sim/fauna/watcher'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { createLayout } from '../src/world/layout'
import { bankHeight, bedHeight, halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

/** What animals make of somebody who has been sitting still for a while, compared with somebody who only stands there. */

const EAST = -Math.PI / 2
const PLACES = [12, 24, 58, 66, 80, 92, 100, 540, 560, 580] as const
/** Places a plan may look at. A thousand take about a tenth of a millisecond. */
const MOST_LOOKS = 3000
/** Somebody who is nearer than this is met and not only seen in the distance, metres. */
const NEAR = 16
const layout = createLayout()
let habitat: Habitat

beforeAll(() => {
  habitat = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight,
    surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? bedHeight(x) + Math.min(0.3, bankHeight(x) * 0.6) : null),
  })
})

type At = Pick<Watcher, 'x' | 'z' | 'yaw' | 'range' | 'stillness'>
const [STANDS, SITS] = [0, 1]
const at = (x: number, stillness: number, yaw = EAST): At => ({ x, z: zAt(x, -3), yaw, range: 70, stillness })

/** Somebody of this kind comes to every place where there is a way for them. */
const visits = (kind: AnimalKind, season: Season, stillness: number, seeds = 6): readonly { readonly wildlife: Wildlife; readonly watcher: At }[] =>
  Array.from({ length: seeds }, (_, n) => n + 1).flatMap((seed) => PLACES.flatMap((x) => {
    const [wildlife, watcher] = [new Wildlife(habitat, createRandom(seed)), at(x, stillness, EAST + seed - 1)]
    return wildlife.summon(kind, season, wildlife.sceneAt(watcher)) ? [{ wildlife, watcher }] : []
  }))
const live = (wildlife: Wildlife, watcher: At, seconds: number, look: (animal: Animal) => void = () => undefined, dt = 1 / 20): void => {
  for (let t = 0; t < seconds; t += dt) {
    wildlife.step(dt, watcher)
    for (const animal of wildlife.animals) look(animal)
  }
}
interface Meeting { /** Metres between the watcher and the first one while it is in view: half of the time it is nearer. */ readonly usual: number; /** Metres from the head to the nearest one ever. */ readonly least: number; /** Seconds in which the first one is near and nothing hides it. */ readonly seen: number }
const meet = (kind: AnimalKind, season: Season, stillness: number): readonly Meeting[] => visits(kind, season, stillness).map(({ wildlife, watcher }) => {
  const eyes: Watcher = { ...watcher, speedX: 0, speedZ: 0 }
  const head = habitat.heightAt(watcher.x, watcher.z) + 1.2
  const inView: number[] = []
  let [first, least, seen] = [-1, Infinity, 0]
  live(wildlife, watcher, 60, ({ id, position }) => {
    const distance = levelDistance(position, watcher)
    least = Math.min(least, Math.hypot(distance, position.y - head))
    if (first < 0) first = id
    if (id !== first || !canSee(eyes, position)) return
    inView.push(distance)
    if (distance < NEAR && isInSight({ habitat, watcher: eyes }, position)) seen += 1 / 20
  })
  return { least, seen, usual: inView.toSorted((one, other) => one - other)[Math.floor(inView.length / 2)] ?? NaN }
})
/** Several tests ask for the same ones. */
const known = new Map<string, readonly Meeting[]>()
const meetings = (kind: AnimalKind, season: Season, stillness: number): readonly Meeting[] => {
  const key = `${kind} ${season} ${stillness}`
  const all = known.get(key) ?? meet(kind, season, stillness)
  known.set(key, all)
  return all
}
const usualOf = (all: readonly Meeting[]): number => mean(all.map(({ usual }) => usual).filter(Number.isFinite))

describe('somebody who sits still', () => {
  it.each([['roeDeer', 'autumn'], ['fox', 'autumn'], ['hare', 'spring'], ['squirrel', 'autumn'], ['tits', 'winter'], ['jay', 'autumn'], ['blackbird', 'spring']] as const)('%s come closer, but never onto their lap', (kind, season) => {
    const [stands, sits] = [meetings(kind, season, STANDS), meetings(kind, season, SITS)]
    expect(stands.length).toBeGreaterThan(9)
    expect(sits.length).toBeGreaterThan(9)
    expect(usualOf(sits)).toBeLessThan(usualOf(stands) * 0.9)
    expect(Math.min(...sits.map(({ least }) => least))).toBeGreaterThan(1)
  })

  /** So far from the first one, and not nearer to any other of the herd. */
  const beside = (watcher: At, wildlife: Wildlife, metres: number): At => {
    const [first, ...others] = wildlife.animals
    const places = Array.from({ length: 16 }, (_, n) => ({ x: first!.position.x + Math.cos(n * 0.39) * metres, z: first!.position.z + Math.sin(n * 0.39) * metres }))
    const room = (place: { readonly x: number; readonly z: number }): number => Math.min(Infinity, ...others.map(({ position }) => levelDistance(position, place)))
    return { ...watcher, ...places.reduce((best, place) => (room(place) > room(best) ? place : best)) }
  }

  it('is hardly noticed by a deer that would run from somebody who stands there', () => {
    const flees = (stillness: number): boolean => {
      const [{ wildlife, watcher }] = visits('roeDeer', 'autumn', STANDS) as [{ wildlife: Wildlife; watcher: At }]
      live(wildlife, watcher, 14)
      const { id } = wildlife.animals[0]!
      // To jump there is no movement: they are simply there.
      let isRunning = false
      live(wildlife, { ...beside(watcher, wildlife, 3.9), stillness }, 1, (animal) => { isRunning ||= animal.id === id && animal.action === 'run' })
      return isRunning
    }
    expect(flees(STANDS)).toBe(true)
    expect(flees(SITS)).toBe(false)
  })

  it('sees them run as soon as they stand up', () => {
    const [{ wildlife, watcher }] = visits('roeDeer', 'autumn', SITS) as [{ wildlife: Wildlife; watcher: At }]
    live(wildlife, watcher, 14)
    const here = beside(watcher, wildlife, 3.9)
    live(wildlife, here, 1)
    expect(wildlife.animals.some(({ action }) => action === 'run')).toBe(false)
    live(wildlife, { ...here, stillness: STANDS }, 1)
    expect(wildlife.animals.some(({ action }) => action === 'run')).toBe(true)
  })

  it('is visited about twice as often, and still not all the time', () => {
    const HOURS = 2
    const perHour = (stillness: number): number => {
      let count = 0
      for (const [n, x] of [24, 66, 92, 560].entries()) {
        const [wildlife, watcher] = [new Wildlife(habitat, createRandom(n + 1)), at(x, stillness)]
        wildlife.configure({ season: 'lateAutumn', weather: 'overcast' })
        let here: readonly AnimalKind[] = []
        for (let t = 0; t < HOURS * 3600; t += 1 / 5) {
          wildlife.step(1 / 5, watcher)
          const { kinds } = wildlife
          count += kinds.filter((kind) => !here.includes(kind)).length
          here = kinds
        }
      }
      return count / HOURS / 4
    }
    const [stands, sits] = [perHour(STANDS), perHour(SITS)]
    expect(sits / stands).toBeGreaterThan(1.5)
    expect(sits / stands).toBeLessThan(2.5)
    // About one in a minute.
    expect(sits).toBeLessThan(75)
    expect([...visitsIn({ season: 'lateAutumn', weather: 'overcast' }).values()].reduce((sum, seconds) => sum + 3600 / seconds, 0)).toBeGreaterThan(stands * 0.8)
  })

  it('has much more to see of those who walk past', () => {
    const seen = (stillness: number): number => mean((['roeDeer', 'fox', 'hare', 'wildBoar'] as const).map((kind) => mean(meetings(kind, 'autumn', stillness).map((meeting) => meeting.seen))))
    expect(seen(SITS)).toBeGreaterThan(seen(STANDS) * 1.6)
    expect(seen(SITS)).toBeGreaterThan(15)
  })

  it('gets a visit from a hedgehog that walks up to them', () => {
    const ends = visits('hedgehog', 'autumn', SITS).map(({ wildlife, watcher }) => {
      const from = levelDistance(wildlife.animals[0]!.position, watcher)
      let least = from
      live(wildlife, watcher, 80, ({ position }) => { least = Math.min(least, levelDistance(position, watcher)) })
      return from - least
    })
    expect(mean(ends)).toBeGreaterThan(3)
  })

  it('never sees anybody appear out of nothing', () => {
    for (const kind of ['roeDeer', 'wildBoar', 'fox', 'hare'] as const) for (const { wildlife, watcher } of visits(kind, 'autumn', SITS)) {
      for (const { position } of wildlife.animals) expect(canSee(watcher, position), kind).toBe(false)
    }
    // A hedgehog is so slow that it is there at once: far enough away not to be seen coming.
    for (const { wildlife, watcher } of visits('hedgehog', 'autumn', SITS)) expect(levelDistance(wildlife.animals[0]!.position, watcher)).toBeGreaterThan(14)
  })

  it('does not hold up the picture with plans', () => {
    // Counted instead of timed: the same on every computer, however busy it is.
    let looks = 0
    const counting = Object.create(habitat, { isFree: { value: (x: number, z: number, room: number) => { looks++; return habitat.isFree(x, z, room) } } }) as Habitat
    for (const kind of ['tits', 'roeDeer', 'squirrel'] as const) for (let seed = 1; seed < 100; seed++) {
      const wildlife = new Wildlife(counting, createRandom(seed))
      looks = 0
      wildlife.summon(kind, 'winter', wildlife.sceneAt(at(66, SITS)))
      expect(looks, kind).toBeLessThan(MOST_LOOKS)
    }
  })
})

it('for somebody who does not sit nothing is different', () => {
  const story = (stillness: number | undefined): string => {
    const wildlife = new Wildlife(habitat, createRandom(4))
    wildlife.configure({ season: 'autumn', weather: 'clear' })
    const seen: string[] = []
    const { stillness: _, ...watcher } = at(66, 0)
    live(wildlife, stillness === undefined ? watcher : { ...watcher, stillness }, 1800, ({ id, position }) => seen.push(`${id} ${position.x} ${position.z}`), 1 / 10)
    return seen.join()
  }
  expect(story(0) === story(undefined)).toBe(true)
  expect(story(1) === story(0)).toBe(false)
})
