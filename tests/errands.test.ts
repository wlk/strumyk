import { beforeAll, describe, expect, it } from 'vitest'
import type { Look } from '../src/config/fauna'
import { SEASONS, type Season } from '../src/config/settings'
import { levelDistance, mean, turnBetween } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { alarmAt } from '../src/sim/fauna/alarm'
import { noseOf } from '../src/sim/fauna/errands'
import { Habitat } from '../src/sim/fauna/habitat'
import type { Member } from '../src/sim/fauna/company'
import { PLANS } from '../src/sim/fauna/plans'
import { advance, setOut, type Animal, type Rest } from '../src/sim/fauna/route'
import { individual } from '../src/sim/fauna/individual'
import { toward, WALKERS, type Place, type Runner, type Scene } from '../src/sim/fauna/walking'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { createLayout, type Layout, type TreePlacement } from '../src/world/layout'
import { stillLevel } from '../src/world/pools'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

/** What animals come for: they go from one thing that is worth a stop to the next, and do something there. */

const STEP = 1 / 20
const EAST = -Math.PI / 2
const FOUR_LEGS = ['roeDeer', 'wildBoar', 'fox', 'hare', 'hedgehog'] as const
type Kind = (typeof FOUR_LEGS)[number]
/** With the nose at the ground. */
const NOSE_DOWN: ReadonlySet<Animal['action']> = new Set<Rest>(['graze', 'sniff', 'dig', 'root', 'drink'])
const layout = createLayout()
let forest: Habitat

beforeAll(() => {
  forest = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight, surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? stillLevel(x) : null),
  })
})

const sceneAt = (x: number, seed: number, habitat = forest): Scene =>
  ({ habitat, watcher: { x, z: zAt(x, -2.5), yaw: EAST, speedX: 0, speedZ: 0, range: 70 }, random: createRandom(seed), isFrozen: false })

interface Visit { readonly members: readonly Member[]; readonly scene: Scene }
/** Somebody of this kind comes to many places along the stream. */
const visits = (kind: Runner, season: Season, most = 25): readonly Visit[] => {
  const found: Visit[] = []
  for (let seed = 1; seed < 200 && found.length < most; seed++) {
    const scene = sceneAt(15 + ((seed * 37) % 600), seed)
    const members = PLANS[kind](scene, season)
    if (members) found.push({ members, scene })
  }
  return found
}
interface Moment { readonly animal: Animal; readonly n: number; readonly time: number }
/** They do what they have planned. Nobody frightens them. */
const live = ({ members, scene }: Visit, look: (all: readonly Moment[], scene: Scene) => void): void => {
  let animals = members.map(({ look: looks, scale, legs }, id) => setOut({ id, look: looks, scale, self: individual(createRandom(id + 1), looks), legs }))
  for (let time = 0; animals.some(({ legs }) => legs.length > 0) && time < 400; time += STEP) {
    animals = animals.map((animal, n) => (time < members[n]!.wait ? animal : advance(animal, STEP)))
    look(animals.map((animal, n) => ({ animal, n, time })).filter(({ animal, n }) => time >= members[n]!.wait && animal.legs.length > 0), scene)
  }
}
/** Seconds that a kind does everything, all of them together. */
const doings = (kind: Kind, season: Season): ReadonlyMap<Animal['action'], number> => {
  const all = new Map<Animal['action'], number>()
  for (const visit of visits(kind, season)) live(visit, (now) => { for (const { animal: { action } } of now) all.set(action, (all.get(action) ?? 0) + STEP) })
  return all
}
const muzzleOf = ({ look, scale, position: { x, z }, forward }: Animal): Place => {
  const long = Math.hypot(forward.x, forward.z)
  return { x: x + (forward.x / long) * noseOf(look) * scale, z: z + (forward.z / long) * noseOf(look) * scale }
}

describe('what animals come for', () => {
  it('foxes sniff and dig, boar root, hares groom themselves, hedgehogs sniff on their way', () => {
    const [fox, boar, hare, hedgehog, deer] = [doings('fox', 'autumn'), doings('wildBoar', 'autumn'), doings('hare', 'spring'), doings('hedgehog', 'summer'), doings('roeDeer', 'autumn')]
    const secondsOf = (all: ReadonlyMap<Animal['action'], number>, ...actions: Animal['action'][]): number => actions.reduce((sum, action) => sum + (all.get(action) ?? 0), 0)
    expect(secondsOf(fox, 'sniff')).toBeGreaterThan(50)
    expect(secondsOf(fox, 'dig')).toBeGreaterThan(20)
    expect(secondsOf(fox, 'graze')).toBe(0)
    // Three quarters of the time that they look for food.
    expect(secondsOf(boar, 'root')).toBeGreaterThan(3 * secondsOf(boar, 'sniff', 'graze'))
    expect(secondsOf(hare, 'groom')).toBeGreaterThan(20)
    expect(secondsOf(hare, 'graze')).toBeGreaterThan(secondsOf(hare, 'groom'))
    expect(secondsOf(hedgehog, 'sniff')).toBeGreaterThan(30)
    // They look up now and then, and not only when somebody comes.
    expect(secondsOf(deer, 'graze')).toBeGreaterThan(2 * secondsOf(deer, 'stand'))
    expect(secondsOf(deer, 'stand')).toBeGreaterThan(0.1 * secondsOf(deer, 'graze'))
  })

  it('deer paw the snow away before they feed', () => {
    expect(doings('roeDeer', 'winter').get('dig')).toBeGreaterThan(20)
    expect(doings('roeDeer', 'summer').get('dig')).toBeUndefined()
  })

  it.each(['fox', 'wildBoar', 'roeDeer'] as const)('%s goes up to trunks, rocks and logs, and has its nose at them', (kind) => {
    let [sniffs, atThings] = [0, 0]
    for (const visit of visits(kind, 'summer', 50)) {
      const seen = new Set<string>()
      live(visit, (now) => {
        for (const { animal, n } of now) {
          const key = `${n} ${animal.position.x} ${animal.position.z}`
          if (animal.action !== 'sniff' || seen.has(key)) continue
          seen.add(key)
          sniffs++
          const nose = muzzleOf(animal)
          const [nearest] = forest.thingsNear(nose.x, nose.z, 2.5).map((thing) => ({ thing, gap: levelDistance(thing, nose) - thing.r })).toSorted((a, b) => a.gap - b.gap)
          if (!nearest || nearest.gap > 0.4) continue
          // It looks at it and not past it.
          const facing = Math.atan2(animal.forward.z, animal.forward.x)
          if (Math.abs(turnBetween(facing, toward(animal.position, nearest.thing))) < 1.2) atThings++
          expect(nearest.gap, `${kind} with its nose in something`).toBeGreaterThan(-0.12)
        }
      })
    }
    expect(sniffs).toBeGreaterThan(10)
    expect(atThings / sniffs).toBeGreaterThan(0.4)
  })

  it('nobody feeds, sniffs or digs on a steep slope, or in the water', () => {
    for (const kind of FOUR_LEGS) for (const visit of visits(kind, 'autumn', 15)) live(visit, (now) => {
      for (const { animal: { action, position: { x, z }, forward } } of now) {
        if (!NOSE_DOWN.has(action)) continue
        const rise = Math.abs(terrainHeight(x + forward.x * 0.3, z + forward.z * 0.3) - terrainHeight(x - forward.x * 0.3, z - forward.z * 0.3)) / 0.6
        expect(rise, `${kind} ${action} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(0.55)
        expect(forest.depthAt(x, z), `${kind} ${action}`).toBeLessThan(0.03)
      }
    })
  })

  it('who drinks stands at the edge, with the mouth above the water', () => {
    let drinks = 0
    for (const kind of ['roeDeer', 'fox', 'wildBoar'] as const) for (const visit of visits(kind, 'summer', 60)) {
      const seen = new Set<number>()
      live(visit, (now) => {
        for (const { animal, n } of now) {
          if (animal.action !== 'drink' || seen.has(n)) continue
          seen.add(n)
          drinks++
          const nose = muzzleOf(animal)
          expect(forest.depthAt(nose.x, nose.z), kind).toBeGreaterThan(0.005)
          expect(animal.position.y - forest.levelAt(nose.x, nose.z), kind).toBeLessThan(0.3)
        }
      })
    }
    expect(drinks).toBeGreaterThan(5)
  })
})

describe('those that come together', () => {
  it('have a place each, and nobody walks through another one', () => {
    let [inside, close, all] = [0, 0, 0]
    for (const [kind, season] of [['roeDeer', 'winter'], ['wildBoar', 'summer'], ['hare', 'spring']] as const) for (let seed = 1; seed < 40; seed++) {
      const wildlife = new Wildlife(forest, createRandom(seed))
      const { watcher } = sceneAt(15 + ((seed * 37) % 600), seed)
      if (!wildlife.summon(kind, season, wildlife.sceneAt(watcher))) continue
      for (let time = 0; time < 120; time += STEP) {
        wildlife.step(STEP, watcher)
        const { animals } = wildlife
        animals.forEach((one, n) => animals.slice(n + 1).forEach((other) => {
          // As long as both of them are from the chest to the rump, one behind the other.
          const room = (noseOf(one.look) * one.scale + noseOf(other.look) * other.scale) * 0.75
          const gap = levelDistance(one.position, other.position) / room
          all++
          if (gap < 1) close++
          if (gap < 0.4) inside++
        }))
      }
    }
    expect(all).toBeGreaterThan(20_000)
    expect(close / all).toBeLessThan(0.02)
    expect(inside / all).toBeLessThan(0.0005)
  })

  it('run together when only one of them is startled', () => {
    let herds = 0
    for (let seed = 1; seed < 120; seed++) {
      const wildlife = new Wildlife(forest, createRandom(seed))
      const { watcher } = sceneAt(15 + ((seed * 37) % 600), seed)
      if (!wildlife.summon('roeDeer', 'winter', wildlife.sceneAt(watcher))) continue
      for (let time = 0; time < 30; time += STEP) wildlife.step(STEP, watcher)
      const [first, ...others] = wildlife.animals.toSorted((a, b) => b.self.shyness - a.self.shyness)
      if (!first || others.length < 2 || [first, ...others].some(({ action }) => action === 'run' || action === 'watch')) continue
      const alarm = ({ self: { shyness }, position }: Animal, at: Place): number => alarmAt({ kind: 'roeDeer', isCurious: false, shyness }, { ...watcher, ...at, speedX: 0, speedZ: 0 }, position)
      // Somebody stands just near enough for the shyest of them, on the side away from the others, who do not mind.
      const middle = { x: mean(others.map(({ position }) => position.x)), z: mean(others.map(({ position }) => position.z)) }
      const [away, metres] = [toward(middle, first.position), alarm(first, watcher) - 0.4]
      const beside = { x: first.position.x + Math.cos(away) * metres, z: first.position.z + Math.sin(away) * metres }
      if (others.some((other) => levelDistance(beside, other.position) < alarm(other, beside) + 0.5)) continue
      herds++
      const ran = new Set<number>()
      for (let time = 0; time < 2.5; time += STEP) {
        wildlife.step(STEP, { ...watcher, ...beside })
        for (const { id, action } of wildlife.animals) if (action === 'run') ran.add(id)
      }
      expect(ran.size, `seed ${seed}`).toBe(others.length + 1)
    }
    expect(herds).toBeGreaterThan(5)
  })

  it('spread out while they are busy, and leave one behind the other', () => {
    let [spread, files] = [0, 0]
    const herds = visits('roeDeer', 'winter', 40).filter(({ members }) => members.length > 2)
    for (const herd of herds) {
      const ends: number[] = []
      let widest = 0
      live(herd, (now) => {
        for (const { n, time } of now) ends[n] = time
        const busy = now.filter(({ animal }) => NOSE_DOWN.has(animal.action))
        if (busy.length < 3) return
        // How far the third one is beside the line through the first two.
        const [a, b, c] = busy.map(({ animal }) => animal.position) as unknown as [Place, Place, Place]
        widest = Math.max(widest, Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / Math.max(1, levelDistance(a, b)))
      })
      if (widest > 1.2) spread++
      if (ends.every((time, n) => n === 0 || time > ends[n - 1]! - 1)) files++
    }
    expect(herds.length).toBeGreaterThan(15)
    expect(spread / herds.length).toBeGreaterThan(0.6)
    expect(files / herds.length).toBeGreaterThan(0.8)
  })
})

describe('a visit', () => {
  it('takes two or three minutes at most, and leads away in the end', () => {
    for (const kind of ['roeDeer', 'wildBoar', 'fox', 'hare'] as const) {
      const lasts = visits(kind, 'autumn').map((visit) => {
        let [last, busy] = [0, 0]
        live(visit, (now) => {
          if (now.length > 0) last = now[0]!.time
          if (now.some(({ animal, n }) => n === 0 && animal.speed === 0)) busy += STEP
        })
        return { last, busy }
      })
      expect(mean(lasts.map(({ busy }) => busy)), kind).toBeGreaterThan(12)
      expect(mean(lasts.map(({ last }) => last)), kind).toBeGreaterThan(35)
      expect(mean(lasts.map(({ last }) => last)), kind).toBeLessThan(185)
    }
  })

  it('leads on in the direction of the last step: nobody turns on the spot after every stop', () => {
    let [stops, sharp] = [0, 0]
    for (const kind of ['fox', 'hare', 'roeDeer'] as const) for (const { members } of visits(kind, 'summer')) for (const { legs } of members) {
      legs.forEach((leg, n) => {
        const next = legs.slice(n + 1).find(({ type }) => type === 'move')
        if (leg.type !== 'move' || next?.type !== 'move') return
        const [a, b] = [leg.points.at(-2)!.at, leg.points.at(-1)!.at]
        const [c, d] = [next.points[0]!.at, next.points[1]!.at]
        if (levelDistance(a, b) < 0.01 || levelDistance(c, d) < 0.01) return
        stops++
        if (Math.abs(turnBetween(toward(a, b), toward(c, d))) > 0.9) sharp++
      })
    }
    expect(stops).toBeGreaterThan(150)
    expect(sharp / stops).toBeLessThan(0.06)
  })

  it('is planned quickly', () => {
    let looks = 0
    const count = (x: number, z: number, room: number): boolean => { looks++; return forest.isFree(x, z, room) }
    const counting = Object.create(forest, { isFree: { value: count } }) as Habitat
    const most = SEASONS.flatMap((season) => FOUR_LEGS.map((kind) => Math.max(...Array.from({ length: 60 }, (_, n) => {
      looks = 0
      PLANS[kind](sceneAt(15 + ((n * 37) % 600), n, counting), season)
      return looks
    }))))
    expect(Math.max(...most)).toBeLessThan(3000)
  })
})

describe('things in the forest', () => {
  const treeAt = (x: number, z: number): TreePlacement => ({ ...layout.trees.find(({ species }) => species === 0)!, x, z, y: 0, scale: 1 })
  const meadow = (trees: readonly TreePlacement[]): Habitat => new Habitat({ trees, boulders: [], wood: [] } as unknown as Layout, new TreeIndex(trees), { heightAt: () => 0, surfaceAt: () => null })

  it('are found when they are near', () => {
    const habitat = meadow([treeAt(200, -40), treeAt(203, -40), treeAt(220, -40)])
    expect(habitat.thingsNear(200.5, -40, 1).length).toBe(1)
    expect(habitat.thingsNear(200.5, -40, 4).length).toBe(2)
    expect(habitat.thingsNear(210, -40, 4)).toHaveLength(0)
  })

  it('and where there are none, everybody still finds something to do', () => {
    const empty = meadow([])
    for (const kind of ['fox', 'roeDeer', 'hare', 'wildBoar'] as const) {
      const plans = Array.from({ length: 12 }, (_, seed) => PLANS[kind](sceneAt(300, seed, empty), 'summer')).filter((members) => members !== null)
      expect(plans.length, kind).toBeGreaterThan(3)
      for (const [first] of plans) expect(first!.legs.filter((leg) => leg.type === 'stay').length, kind).toBeGreaterThan(1)
    }
  })
})

it('the nose of everybody is known', () => {
  const looks: readonly Look[] = ['squirrel', 'roeDoe', 'fawn', 'boar', 'piglet', 'fox', 'hare', 'hedgehog']
  for (const look of looks) expect(noseOf(look), look).toBeGreaterThan(0.05)
  expect(WALKERS.fox.room).toBeLessThan(noseOf('fox'))
})
