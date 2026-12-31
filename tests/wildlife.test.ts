import { beforeAll, describe, expect, it } from 'vitest'
import type { AnimalKind } from '../src/config/fauna'
import { SEASONS, type Season, type Weather } from '../src/config/settings'
import { distance, levelDistance, vec3 } from '../src/core/math'
import { between, createRandom } from '../src/core/random'
import { escapeUpTree } from '../src/sim/fauna/climbing'
import { individual } from '../src/sim/fauna/individual'
import { Habitat } from '../src/sim/fauna/habitat'
import { PLANS } from '../src/sim/fauna/plans'
import { move, setOut, turnBack, UP, type Animal } from '../src/sim/fauna/route'
import { canSee, type Watcher } from '../src/sim/fauna/watcher'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { createLayout } from '../src/world/layout'
import { distanceToWalls } from '../src/world/site'
import { bankHeight, bedHeight, halfWidth, streamDistance, zAt } from '../src/world/stream'
import { SITE_LEVEL, terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

const STEP = 1 / 60
const EAST = -Math.PI / 2
/** Places a plan may look at. A thousand take about a tenth of a millisecond. */
const MOST_LOOKS = 3000
const layout = createLayout()
let habitat: Habitat

beforeAll(() => {
  habitat = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight,
    // Still water a hand deep is enough here: nobody looks at the current.
    surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? bedHeight(x) + Math.min(0.3, bankHeight(x) * 0.6) : null),
  })
})

type Way = (seconds: number) => Pick<Watcher, 'x' | 'z' | 'yaw'>
const standing = (x: number, distance = -3): Way => () => ({ x, z: zAt(x, distance), yaw: EAST })
/** Up and down the stream at walking pace. */
const strolling: Way = (seconds) => {
  const [length, metres] = [560, seconds * 2]
  const back = Math.floor(metres / length) % 2 === 1
  const x = 20 + (back ? length - (metres % length) : metres % length)
  return { x, z: zAt(x, -3), yaw: back ? -EAST : EAST }
}

interface Seen { readonly animal: Animal; readonly watcher: Pick<Watcher, 'x' | 'z' | 'yaw'>; readonly isNew: boolean; readonly time: number }
const live = (wildlife: Wildlife, seconds: number, way: Way, look: (seen: Seen) => void = () => undefined, dt = STEP): void => {
  const known = new Set(wildlife.animals.map(({ id }) => id))
  for (let time = 0; time < seconds; time += dt) {
    const watcher = way(time)
    wildlife.step(dt, { ...watcher, range: 70 })
    for (const animal of wildlife.animals) {
      look({ animal, watcher, time, isNew: !known.has(animal.id) })
      known.add(animal.id)
    }
  }
}
const forest = (season: Season, weather: Weather = 'clear', seed = 1): Wildlife => {
  const wildlife = new Wildlife(habitat, createRandom(seed))
  wildlife.configure({ season, weather })
  return wildlife
}
/** Somebody of this kind for a player who stands somewhere along the stream. */
const visit = (kind: AnimalKind, season: Season, places: readonly number[] = [12, 24, 58, 66, 80, 92, 100, 540, 560, 580]): { readonly wildlife: Wildlife; readonly way: Way } => {
  for (let seed = 1; seed < 30; seed++) for (const x of places) {
    const [way, wildlife] = [standing(x), new Wildlife(habitat, createRandom(seed))]
    // Without a season nobody else comes along.
    if (wildlife.summon(kind, season, wildlife.sceneAt({ ...way(0), range: 70 }))) return { wildlife, way }
  }
  throw new Error(`No place for ${kind}`)
}

describe('visits', () => {
  it('a squirrel comes a few times an hour, a roe deer now and then', () => {
    const [minutes, first] = [180, new Map<string, Set<number>>()]
    const wildlife = forest('autumn')
    live(wildlife, minutes * 60, strolling, ({ animal, isNew }) => { if (isNew) first.set(animal.look, (first.get(animal.look) ?? new Set()).add(animal.id)) }, 1 / 20)
    const squirrels = first.get('squirrel')!.size
    expect(squirrels).toBeGreaterThan(minutes / 20)
    expect(squirrels).toBeLessThan(minutes / 5)
    const deer = (first.get('roeBuck')?.size ?? 0) + (first.get('roeDoe')?.size ?? 0)
    expect(deer).toBeGreaterThan(2)
    // Deer come in twos and threes, and still there are not more of them.
    expect(deer).toBeLessThan(squirrels * 1.5)
    expect(first.get('crane')?.size ?? 0).toBeGreaterThan(0)
    expect(first.get('bullfinch')).toBeUndefined()
  })

  it('the same seed brings the same animals', () => {
    const looks = (): string => {
      const seen: string[] = []
      live(forest('winter', 'clear', 4), 1800, strolling, ({ animal, isNew }) => { if (isNew) seen.push(`${animal.look} ${animal.position.x.toFixed(2)}`) }, 1 / 20)
      return seen.join()
    }
    expect(looks()).toBe(looks())
    expect(looks().length).toBeGreaterThan(20)
  })

  it('winter has bullfinches and squirrels in their grey coat, summer has neither', () => {
    const looks = (season: Season) => {
      const seen = new Set<string>()
      live(forest(season), 5400, strolling, ({ animal }) => seen.add(animal.look), 1 / 20)
      return seen
    }
    const [winter, summer] = [looks('winter'), looks('summer')]
    expect(winter).toContain('bullfinch')
    expect(winter).toContain('squirrelWinter')
    expect(summer).not.toContain('bullfinch')
    expect(summer).toContain('squirrel')
  })
})

describe('on the ground', () => {
  it.each(['roeDeer', 'wildBoar', 'fox', 'hare'] as const)('%s comes from out of sight and passes in view, not too close', (kind) => {
    const { wildlife, way } = visit(kind, 'spring')
    const watcher: Watcher = { ...way(0), speedX: 0, speedZ: 0, range: 70 }
    let [seconds, nearest] = [0, Infinity]
    live(wildlife, 90, way, ({ animal, isNew }) => {
      if (isNew) expect(canSee(watcher, animal.position)).toBe(false)
      if (canSee(watcher, animal.position) && levelDistance(animal.position, watcher) < 32) seconds += STEP
      nearest = Math.min(nearest, levelDistance(animal.position, watcher))
    })
    expect(seconds).toBeGreaterThan(5)
    expect(nearest).toBeGreaterThan(4)
  })

  it('nobody walks through trunks, sinks into the ground or jumps from place to place', () => {
    for (const kind of ['roeDeer', 'wildBoar', 'fox', 'hare', 'hedgehog', 'squirrel'] as const) {
      const { wildlife, way } = visit(kind, 'summer')
      live(wildlife, 120, way, ({ animal: { position, before, up, look } }) => {
        expect(distance(position, before), look).toBeLessThan(0.3)
        if (up.y < 0.5) return // on a trunk
        const above = position.y - terrainHeight(position.x, position.z)
        expect(above, look).toBeGreaterThan(-0.25)
        expect(above, look).toBeLessThan(0.45)
        if (kind === 'squirrel') return
        const inTree = layout.trees.some((tree) => tree.species === 0 && levelDistance(tree, position) < 0.27 * tree.scale)
        expect(inTree, look).toBe(false)
      })
    }
  })

  it('a deer runs away from somebody who comes close', () => {
    const { wildlife, way } = visit('roeDeer', 'winter')
    live(wildlife, 20, way)
    const { position, id } = wildlife.animals[0]!
    const near: Way = () => ({ x: position.x + 3, z: position.z, yaw: EAST })
    live(wildlife, 6, near)
    const deer = wildlife.animals.find((animal) => animal.id === id)
    expect(deer ? levelDistance(deer.position, near(0)) : Infinity).toBeGreaterThan(18)
  })

  it('a hedgehog rolls up instead', () => {
    const { wildlife, way } = visit('hedgehog', 'summer')
    live(wildlife, 5, way)
    const { position } = wildlife.animals[0]!
    live(wildlife, 1, () => ({ x: position.x + 0.8, z: position.z, yaw: EAST }))
    const [hedgehog] = wildlife.animals
    expect(hedgehog!.action).toBe('sit')
    expect(levelDistance(hedgehog!.position, position)).toBeLessThan(0.3)
  })
})

describe('squirrels', () => {
  it('climb down one tree, cross the ground and climb up another one', () => {
    const { wildlife, way } = visit('squirrel', 'summer')
    const actions = new Set<string>()
    let [highest, last] = [0, Infinity]
    const trees = new Set<number>()
    live(wildlife, 150, way, ({ animal: { position, up, action } }) => {
      actions.add(action)
      if (up.y > 0.5) return
      last = position.y - terrainHeight(position.x, position.z)
      highest = Math.max(highest, last)
      const tree = layout.trees.toSorted((a, b) => levelDistance(a, position) - levelDistance(b, position))[0]!
      if (last < 1.5) trees.add(tree.id)
    }, 1 / 10)
    expect(actions).toContain('climb')
    expect([...actions].some((action) => action === 'run' || action === 'hop')).toBe(true)
    expect(trees.size).toBeGreaterThanOrEqual(2)
    expect(highest).toBeGreaterThan(3)
    expect(last).toBeGreaterThan(3)
    expect(wildlife.animals).toHaveLength(0)
  })
})

describe('birds', () => {
  it.each([['tits', 'winter'], ['blackbird', 'spring'], ['jay', 'autumn'], ['woodpecker', 'winter'], ['bullfinches', 'winter'], ['kingfisher', 'summer']] as const)('%s fly in, stay in view for a while and are gone in the end', (kind, season) => {
    const { wildlife, way } = visit(kind, season)
    const watcher: Watcher = { ...way(0), speedX: 0, speedZ: 0, range: 70 }
    let seconds = 0
    live(wildlife, 180, way, ({ animal: { position, before } }) => {
      expect(distance(position, before)).toBeLessThan(0.3)
      expect(position.y).toBeGreaterThan(terrainHeight(position.x, position.z) - 0.1)
      if (canSee(watcher, position) && levelDistance(position, watcher) < 25) seconds += STEP
    })
    expect(seconds).toBeGreaterThan(1)
    expect(wildlife.animals).toHaveLength(0)
  })

  it('mallards land on open water and swim there', () => {
    const { wildlife, way } = visit('mallards', 'summer', [112, 122, 612, 622])
    let swum = 0
    live(wildlife, 60, way, ({ animal: { action, position } }) => {
      if (action !== 'swim' && action !== 'float') return
      swum++
      expect(Math.abs(streamDistance(position.x, position.z))).toBeLessThan(halfWidth(position.x) + 0.3)
    })
    expect(swum).toBeGreaterThan(300)
  })

  it('cranes pass high above the trees and call', () => {
    const { wildlife, way } = visit('cranes', 'autumn')
    expect(wildlife.animals.length).toBeGreaterThanOrEqual(7)
    let calls = 0
    for (let t = 0; t < 40; t += STEP) {
      const heard = wildlife.step(STEP, { ...way(t), range: 70 })
      calls += heard.filter(({ voice }) => voice === 'crane').length
      for (const { position } of wildlife.animals) expect(position.y - terrainHeight(way(t).x, way(t).z)).toBeGreaterThan(30)
    }
    expect(calls).toBeGreaterThan(1)
    expect(wildlife.kinds).not.toContain('cranes')
  })
})

it('one moment of the forest costs next to nothing', () => {
  const wildlife = forest('spring')
  live(wildlife, 120, strolling)
  const start = performance.now()
  const steps = 3600
  live(wildlife, steps * STEP, strolling)
  expect((performance.now() - start) / steps).toBeLessThan(0.4)
})

describe('the tower', () => {
  it('is walked and flown around, and no bird sits inside', () => {
    const inside: string[] = []
    let close = 0
    for (const kind of ['squirrel', 'fox', 'roeDeer', 'hedgehog', 'tits', 'blackbird', 'jay', 'woodpecker', 'bullfinches'] as const) {
      for (let seed = 1; seed < 9; seed++) {
        const [way, wildlife] = [standing(seed % 2 ? 84 : 78, 4), new Wildlife(habitat, createRandom(seed))]
        if (!wildlife.summon(kind, 'autumn', wildlife.sceneAt({ ...way(0), range: 70 }))) continue
        live(wildlife, 60, way, ({ animal: { position: { x, y, z }, look, action } }) => {
          const room = distanceToWalls(x, z)
          if (room < 3) close++
          if (room === 0 && y < SITE_LEVEL + 9) inside.push(`${look} ${action} at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`)
        }, 1 / 20)
      }
    }
    expect([...new Set(inside)].slice(0, 5)).toEqual([])
    expect(close).toBeGreaterThan(20)
  })
})

describe('small print', () => {
  it('a squirrel that is startled never jumps to its tree', () => {
    let escapes = 0
    for (let seed = 1; seed < 40; seed++) for (const x of [24, 66, 100, 560]) {
      const random = createRandom(seed)
      const from = { x: x + between(random, -8, 8), z: zAt(x, between(random, -9, 9)) }
      const watcher = { x: from.x - 1.5, z: from.z, yaw: EAST, range: 70, speedX: 0, speedZ: 0 }
      const escape = escapeUpTree({ habitat, random, isFrozen: false, watcher }, from)
      if (!escape) continue
      escapes++
      let at: { x: number; z: number } = from
      for (const leg of escape.legs) if (leg.type === 'move') {
        expect(levelDistance(at, leg.points[0]!.at)).toBeLessThan(1)
        for (const [n, { at: point }] of leg.points.entries()) if (n > 0) expect(levelDistance(leg.points[n - 1]!.at, point)).toBeLessThan(1.2)
        at = leg.points.at(-1)!.at
      }
    }
    expect(escapes).toBeGreaterThan(50)
  })

  it('turning back starts where the animal is', () => {
    const points = [0, 1, 2, 3].map((x) => ({ at: vec3(x, 0, 0), up: UP }))
    const animal = { ...setOut({ id: 1, look: 'squirrel', scale: 1, self: individual(createRandom(1), 'squirrel'), legs: [move(points, 'climb', 1)] }), progress: 2.6, position: vec3(2.6, 0, 0) }
    expect(turnBack(animal, 'climb', 1)!.points[0]!.at.x).toBeCloseTo(2.6)
  })

  it('who arrives calling is heard', () => {
    const { wildlife, way } = visit('cranes', 'autumn')
    expect(wildlife.step(STEP, { ...way(0), range: 70 }).map(({ voice }) => voice)).toContain('crane')
    expect(wildlife.step(STEP, { ...way(STEP), range: 70 })).toHaveLength(0)
  })

  it('who does not belong to the new season leaves', () => {
    const [way, wildlife] = [standing(66), forest('autumn')]
    expect([...Array(20)].some(() => wildlife.summon('hedgehog', 'autumn', wildlife.sceneAt({ ...way(0), range: 70 })))).toBe(true)
    live(wildlife, 1, way)
    wildlife.configure({ season: 'winter', weather: 'clear' })
    live(wildlife, 240, way, undefined, 1 / 20)
    expect(wildlife.kinds).not.toContain('hedgehog')
  })

  it('every plan leads somewhere: who only stands around could not even come', () => {
    let members = 0
    for (const kind of Object.keys(PLANS) as AnimalKind[]) for (const season of SEASONS) for (let seed = 1; seed < 25; seed++) {
      const scene = { habitat, watcher: { ...standing(20 + ((seed * 37) % 600))(0), speedX: 0, speedZ: 0, range: 70 }, random: createRandom(seed), isFrozen: false }
      for (const { legs } of PLANS[kind](scene, season) ?? []) {
        members++
        const way = legs.find((leg) => leg.type === 'move')
        expect(way?.lengths[1] ?? 0, `${kind} in ${season}, seed ${seed}`).toBeGreaterThan(0)
      }
    }
    expect(members).toBeGreaterThan(2000)
  })

  it('no plan looks at so many places that the picture stops', () => {
    // Counted instead of timed: the same on every computer, however busy it is.
    let looks = 0
    const counting = Object.create(habitat, { isFree: { value: (x: number, z: number, room: number) => { looks++; return habitat.isFree(x, z, room) } } }) as Habitat
    const way = standing(66)
    const counts = Array.from({ length: 300 }, (_, n) => {
      looks = 0
      const wildlife = new Wildlife(counting, createRandom(n + 1))
      wildlife.summon('tits', 'winter', wildlife.sceneAt({ ...way(0), range: 70 }))
      return looks
    }).toSorted((one, other) => one - other)
    expect(counts.at(-1)!).toBeLessThan(MOST_LOOKS)
  })
})
