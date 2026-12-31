import { beforeAll, describe, expect, it } from 'vitest'
import type { AnimalKind } from '../src/config/fauna'
import type { Season } from '../src/config/settings'
import { levelDistance } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { alarmAt } from '../src/sim/fauna/alarm'
import { Habitat } from '../src/sim/fauna/habitat'
import type { Animal } from '../src/sim/fauna/route'
import type { Watcher } from '../src/sim/fauna/watcher'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { createLayout } from '../src/world/layout'
import { bankHeight, bedHeight, halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

const STEP = 1 / 60
const [SNEAKING, WALKING, RUNNING] = [1, 2.1, 4.3]
const layout = createLayout()
let habitat: Habitat

beforeAll(() => {
  habitat = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight,
    surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? bedHeight(x) + Math.min(0.3, bankHeight(x) * 0.6) : null),
  })
})

type Place = Pick<Watcher, 'x' | 'z' | 'yaw'>
const FLEES: ReadonlySet<string> = new Set(['run', 'fly', 'climb'])

interface Met { readonly from: number; readonly flownAt: number; readonly looked: number; readonly furthest: number }
/**
 * Somebody goes up to an animal that has come into view, `from` so many metres away. `flownAt`: how far away it was when it fled, and `looked`: how
 * long it looked at them before. `furthest`: how far it got from them within the next seconds.
 */
const meet = (kind: AnimalKind, season: Season, speed: number, seed: number): Met | null => {
  const wildlife = new Wildlife(habitat, createRandom(seed))
  let at: Place = { x: 12 + (seed % 9) * 11, z: zAt(12 + (seed % 9) * 11, -3), yaw: -Math.PI / 2 }
  if (!wildlife.summon(kind, season, wildlife.sceneAt({ ...at, range: 70 }))) return null
  const step = (): Animal | undefined => { wildlife.step(STEP, { ...at, range: 70 }); return wildlife.animals[0] }
  // It comes, and goes about its business.
  let animal = step()
  for (let t = 0; t < 40 && !(animal && levelDistance(animal.position, at) < 26 && ['graze', 'peck', 'stand', 'sit', 'perch', 'cling', 'hop', 'walk'].includes(animal.action)); t += STEP) animal = step()
  if (!animal || levelDistance(animal.position, at) > 26) return null
  const [{ id }, from] = [animal, levelDistance(animal.position, at)]
  let [looked, flownAt, furthest] = [0, Number.NaN, 0]
  for (let t = 0; t < 30; t += STEP) {
    const now = wildlife.animals.find((one) => one.id === id)
    if (!now) return { from, flownAt, looked, furthest: Math.max(furthest, 40) }
    const away = levelDistance(now.position, at)
    if (Number.isNaN(flownAt)) {
      if (now.action === 'watch') looked += STEP
      if (FLEES.has(now.action) && now.speed > 0.5) flownAt = away
      const share = Math.min(1, (speed * STEP) / Math.max(away, 0.1))
      at = { ...at, x: at.x + (now.position.x - at.x) * share, z: at.z + (now.position.z - at.z) * share }
    } else furthest = Math.max(furthest, away)
    step()
  }
  return { from, flownAt, looked, furthest }
}
const meetings = (kind: AnimalKind, season: Season, speed: number, count = 6): readonly Met[] => {
  const met: Met[] = []
  for (let seed = 1; seed < 60 && met.length < count; seed++) { const one = meet(kind, season, speed, seed); if (one) met.push(one) }
  return met
}
const middle = (values: readonly number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!

describe('animals that see somebody come', () => {
  it.each([['roeDeer', 'spring', 13], ['wildBoar', 'autumn', 11], ['fox', 'winter', 12], ['hare', 'spring', 8], ['squirrel', 'summer', 4], ['blackbird', 'spring', 4], ['jay', 'autumn', 6]] as const)('%s: flee from a walker long before they are close, and get away', (kind, season, least) => {
    const met = meetings(kind, season, WALKING)
    expect(met.length).toBeGreaterThan(3)
    expect(met.every(({ flownAt }) => flownAt > 0), 'all of them flee').toBe(true)
    expect(middle(met.map(({ flownAt }) => flownAt))).toBeGreaterThan(least)
    expect(middle(met.map(({ furthest }) => furthest))).toBeGreaterThan(kind === 'squirrel' ? 4 : 24)
  })

  it('look up for a moment before they run, if there is time for it', () => {
    const looked = meetings('roeDeer', 'spring', WALKING).map((met) => met.looked)
    expect(middle(looked)).toBeGreaterThan(0.25)
    expect(middle(looked)).toBeLessThan(2.5)
  })

  it('let somebody who sneaks come closer', () => {
    // Only foxes that were far enough away to begin with can tell.
    const [sneaking, walking] = [SNEAKING, WALKING].map((speed) => middle(meetings('fox', 'winter', speed, 24).filter(({ from }) => from > 17).map(({ flownAt }) => flownAt)))
    expect(sneaking).toBeLessThan(walking! * 0.8)
  })

  it('notice a runner earlier than a walker, and somebody who comes up to them earlier than one who passes by', () => {
    const fox = { kind: 'fox', isCurious: false, shyness: 1 } as const
    const noticed = (speedX: number, speedZ = 0): number => alarmAt(fox, { x: 0, z: 0, yaw: 0, range: 70, speedX, speedZ }, { x: 20, z: 0 })
    const [still, sneaking, walking, running] = [0, SNEAKING, WALKING, RUNNING].map((speed) => noticed(speed))
    expect(still).toBeLessThan(sneaking!)
    expect(sneaking).toBeLessThan(walking!)
    expect(walking).toBeLessThan(running!)
    expect(noticed(0, WALKING)).toBeLessThan(walking! * 0.8)
    expect(noticed(-WALKING)).toBeLessThan(noticed(0, WALKING))
  })

  it('stay for somebody who stands still', () => {
    let seconds = 0
    for (let seed = 1; seed < 40; seed++) {
      const wildlife = new Wildlife(habitat, createRandom(seed))
      const at: Place = { x: 12 + (seed % 9) * 11, z: zAt(12 + (seed % 9) * 11, -3), yaw: -Math.PI / 2 }
      if (!wildlife.summon('roeDeer', 'spring', wildlife.sceneAt({ ...at, range: 70 }))) continue
      for (let t = 0; t < 60; t += STEP) {
        wildlife.step(STEP, { ...at, range: 70 })
        for (const { action, position } of wildlife.animals) if (levelDistance(position, at) < 26) { seconds += STEP; expect(action).not.toBe('run') }
      }
      break
    }
    expect(seconds).toBeGreaterThan(10)
  })

  /** A deer in the middle of its way, and somebody who can be sent after it. While `cornered` there is no way anywhere. */
  const deerOnItsWay = () => {
    const state = { cornered: false }
    const maze = Object.create(habitat, { isFree: { value: (x: number, z: number, room: number) => !state.cornered && habitat.isFree(x, z, room) } }) as Habitat
    const wildlife = new Wildlife(maze, createRandom(5))
    const place = [24, 58, 66, 80, 100, 540].map((x): Place => ({ x, z: zAt(x, -3), yaw: -Math.PI / 2 }))
      .find((at) => wildlife.summon('roeDeer', 'spring', wildlife.sceneAt({ ...at, range: 70 })))!
    for (let t = 0; t < 60 && wildlife.animals[0]?.action !== 'graze'; t += STEP) wildlife.step(STEP, { ...place, range: 70 })
    for (let t = 0; t < 60 && wildlife.animals[0]?.action !== 'walk'; t += STEP) wildlife.step(STEP, { ...place, range: 70 })
    for (let t = 0; t < 1; t += STEP) wildlife.step(STEP, { ...place, range: 70 })
    return { wildlife, place, state }
  }

  it('that find no way out watch whoever stands before them, and go on from there once they are gone', () => {
    const { wildlife, place, state } = deerOnItsWay()
    const [deer] = wildlife.animals
    expect(deer?.action).toBe('walk')
    state.cornered = true
    let [longest, legs] = [0, 0]
    const live = (seconds: number, at: (deer: Animal, t: number) => Place): void => {
      for (let t = 0; t < seconds && wildlife.animals[0]; t += STEP) {
        const [before] = wildlife.animals
        wildlife.step(STEP, { ...at(before!, t), range: 70 })
        const [now] = wildlife.animals
        if (!now) return
        longest = Math.max(longest, levelDistance(now.position, before!.position))
        legs = Math.max(legs, now.legs.length)
      }
    }
    // Somebody walks to and fro in front of it for a while.
    live(20, ({ position }, t) => ({ ...place, x: position.x + 9 + Math.sin(t) * 2, z: position.z }))
    expect(wildlife.animals[0]!.action).toBe('watch')
    expect(legs).toBeLessThanOrEqual(deer!.legs.length + 1)
    state.cornered = false
    live(25, () => ({ ...place, x: place.x - 90 }))
    // Nobody jumps: a deer in flight covers 15 cm in a step.
    expect(longest).toBeLessThan(0.25)
  })

  it('mind no camera that flies over them', () => {
    /** Straight over the deer, or up to it on foot. Returns what it did until then. */
    const comes = (speed: number, isCamera: boolean): ReadonlySet<string | undefined> => {
      const { wildlife } = deerOnItsWay()
      const { id } = wildlife.animals[0]!
      const did = new Set<string | undefined>()
      let x = wildlife.animals[0]!.position.x - 28
      for (let t = 0; t < 28 / speed; t += STEP) {
        const deer = wildlife.animals.find((one) => one.id === id)
        x += speed * STEP
        wildlife.step(STEP, { x, z: deer?.position.z ?? 0, yaw: -Math.PI / 2, range: 70, isCamera })
        did.add(deer?.action)
      }
      return did
    }
    const under = comes(10, true)
    expect(under.has(undefined)).toBe(false)
    expect(under.has('run')).toBe(false)
    expect(comes(4, false).has('run')).toBe(true)
  })

  it('run again from somebody who goes after them', () => {
    const wildlife = new Wildlife(habitat, createRandom(5))
    let at: Place | null = null
    for (const x of [24, 58, 66, 80, 100, 540]) {
      const place = { x, z: zAt(x, -3), yaw: -Math.PI / 2 }
      if (wildlife.summon('roeDeer', 'spring', wildlife.sceneAt({ ...place, range: 70 }))) { at = place; break }
    }
    let here = at!
    let closest = Infinity
    // Faster than any deer walks, for a minute.
    for (let t = 0; t < 60; t += STEP) {
      const [deer] = wildlife.animals
      if (!deer) break
      const away = levelDistance(deer.position, here)
      if (t > 12) closest = Math.min(closest, away)
      if (t > 8) here = { ...here, x: here.x + ((deer.position.x - here.x) / away) * 5 * STEP, z: here.z + ((deer.position.z - here.z) / away) * 5 * STEP }
      wildlife.step(STEP, { ...here, range: 70 })
    }
    expect(closest).toBeGreaterThan(9)
  })
})
