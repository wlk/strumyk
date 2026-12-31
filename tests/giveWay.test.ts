import { beforeAll, describe, expect, it } from 'vitest'
import type { Look } from '../src/config/fauna'
import { distance, vec3, type Vec3 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { noseOf } from '../src/sim/fauna/errands'
import { givesWay } from '../src/sim/fauna/giveWay'
import { Habitat } from '../src/sim/fauna/habitat'
import { individual } from '../src/sim/fauna/individual'
import { advance, move, pausing, setOut, stay, UP, type Animal, type Gait, type Leg } from '../src/sim/fauna/route'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { createLayout } from '../src/world/layout'
import { stillLevel } from '../src/world/pools'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

/** Those of a kind make room for each other, and take each other along. Neither may stop somebody who cannot stop there. */

const STEP = 1 / 30
let ids = 0
const onItsWay = (look: Look, gait: Gait, from: Vec3, to: Vec3, first: readonly Leg[] = []): Animal =>
  setOut({ id: ++ids, look, scale: 1, self: individual(createRandom(1), look), legs: [...first, move([{ at: from, up: UP }, { at: to, up: UP }], gait, 1)] })
const doe = (from: number, to: number, first: readonly Leg[] = []): Animal => onItsWay('roeDoe', 'walk', vec3(from, 0, 0), vec3(to, 0, 0), first)
const CLOSE = noseOf('roeDoe') * 2 * 0.6

describe('somebody who has another one in front', () => {
  it('waits for them, whether they stand there or go on', () => {
    expect(givesWay(doe(0, 9), doe(CLOSE, 9))).toBe(true)
    expect(givesWay(doe(0, 9), doe(CLOSE, 9, [stay('graze', 5)]))).toBe(true)
    // Not for those behind it or further on, and not while it feeds itself.
    expect(givesWay(doe(CLOSE, 9), doe(0, 9))).toBe(false)
    expect(givesWay(doe(0, 9), doe(CLOSE * 3, 9))).toBe(false)
    expect(givesWay(doe(0, 9, [stay('graze', 5)]), doe(CLOSE, 9))).toBe(false)
  })

  it('goes on if they have come toward each other and it was there first, also after both have stopped', () => {
    const [one, other] = [doe(0, 9), doe(CLOSE, -9)]
    for (const [a, b] of [[one, other], [pausing(one), pausing(other)]] as const) {
      expect(givesWay(a, b)).toBe(false)
      expect(givesWay(b, a)).toBe(true)
    }
  })

  it('does not stop in the air or on a trunk, nor for those above it', () => {
    const near = noseOf('greatTit') * 2 * 0.6
    const tit = (gait: Gait, from: Vec3, first: readonly Leg[] = []): Animal => onItsWay('greatTit', gait, from, vec3(from.x + 9, from.y, 0), first)
    expect(givesWay(tit('fly', vec3(0, 3, 0)), tit('fly', vec3(near, 3, 0), [stay('perch', 5)]))).toBe(false)
    expect(givesWay(tit('climb', vec3(0, 3, 0)), tit('climb', vec3(near, 3, 0)))).toBe(false)
    expect(givesWay(tit('hop', vec3(0, 0, 0)), tit('hop', vec3(near, 0, 0)))).toBe(true)
    expect(givesWay(tit('hop', vec3(0, 0, 0)), tit('hop', vec3(near, 3, 0), [stay('perch', 5)]))).toBe(false)
  })
})

describe('birds', () => {
  let forest: Habitat
  beforeAll(() => {
    const layout = createLayout()
    forest = new Habitat(layout, new TreeIndex(layout.trees), {
      heightAt: terrainHeight, surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? stillLevel(x) : null),
    })
  })
  const isInAir = ({ legs: [leg] }: Animal): boolean => leg?.type === 'move' && (leg.gait === 'fly' || leg.gait === 'glide')

  it.each(['tits', 'bullfinches', 'jay', 'mallards'] as const)('that are in the air fly on, also when others of them are frightened: %s', (kind) => {
    let [flown, frightened] = [0, 0]
    const halts: string[] = []
    for (let seed = 1; seed < 60; seed++) {
      const wildlife = new Wildlife(forest, createRandom(seed))
      const x = 15 + ((seed * 37) % 600)
      const watcher = { x, z: zAt(x, -2.5), yaw: -Math.PI / 2, range: 70 }
      if (!wildlife.summon(kind, 'winter', wildlife.sceneAt(watcher))) continue
      let at = watcher
      for (let time = 0; time < 45; time += STEP) {
        const before = new Map(wildlife.animals.map((animal) => [animal.id, animal]))
        // Now and then somebody turns up right beside one of them that sits.
        const sitting = wildlife.animals.find((animal) => !isInAir(animal))
        if (sitting && wildlife.animals.length > 1 && Math.floor(time / 6) !== Math.floor((time - STEP) / 6)) {
          at = { ...watcher, x: sitting.position.x + 1, z: sitting.position.z }
          frightened++
        }
        wildlife.step(STEP, at)
        for (const now of wildlife.animals) {
          const last = before.get(now.id)
          if (!last || !isInAir(last)) continue
          flown++
          const [leg] = last.legs
          const isThere = leg?.type === 'move' && distance(leg.points.at(-1)!.at, now.position) < 0.01
          if (!isThere && distance(last.position, now.position) < 0.001) halts.push(`${kind} ${seed} at ${time.toFixed(1)} s: ${now.action}`)
        }
      }
    }
    expect(flown).toBeGreaterThan(1000)
    expect(frightened).toBeGreaterThan(10)
    expect(halts).toEqual([])
  })
})

it('who has stopped for somebody goes on afterwards', () => {
  let one = doe(0, 9)
  const other = doe(CLOSE, 9, [stay('graze', 1)])
  for (let n = 0; n < 10; n++) one = givesWay(one, other) ? pausing(one) : advance(one, STEP)
  expect(one.position.x).toBe(0)
  for (let n = 0; n < 60; n++) one = advance(one, STEP)
  expect(one.position.x).toBeGreaterThan(1)
})
