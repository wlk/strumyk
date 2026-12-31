import { beforeAll, describe, expect, it } from 'vitest'
import type { AnimalKind, Look } from '../src/config/fauna'
import type { Season } from '../src/config/settings'
import { levelDistance, mean } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { atTray } from '../src/sim/fauna/atTray'
import { trunksNear } from '../src/sim/fauna/climbing'
import { squirrelAtTray } from '../src/sim/fauna/crumbs'
import { appetite, Guests } from '../src/sim/fauna/feeding'
import { Habitat } from '../src/sim/fauna/habitat'
import type { Animal, Leg } from '../src/sim/fauna/route'
import { isInSight } from '../src/sim/fauna/sight'
import type { Scene } from '../src/sim/fauna/walking'
import { canSee, type Watcher } from '../src/sim/fauna/watcher'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { FEEDER, HIDE, TRAY } from '../src/world/feeder'
import { createLayout } from '../src/world/layout'
import { START } from '../src/world/places'
import { localOf, placeIn } from '../src/world/site'
import { bankHeight, bedHeight, halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

/** Animals that eat at the feeder, seen by somebody who sits in the hide. */

/** Places a plan may look at. A thousand take about a tenth of a millisecond. */
const MOST_LOOKS = 3000
/** Somebody small may disappear in the undergrowth here, metres. */
const TOO_FAR_TO_TELL = 32
/** From the middle of the back to the side, metres at scale 1. */
const HALF_WIDTH: Partial<Record<Look, number>> = { roeBuck: 0.14, roeDoe: 0.14, roeWinter: 0.14, fawn: 0.14, boar: 0.19, piglet: 0.08, hare: 0.08 }
const GUESTS = ['roeDeer', 'wildBoar', 'hare', 'squirrel', 'tits', 'blackbird', 'jay', 'bullfinches'] as const
const layout = createLayout()
let habitat: Habitat

beforeAll(() => {
  habitat = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight,
    surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? bedHeight(x) + Math.min(0.3, bankHeight(x) * 0.6) : null),
  })
})

type At = Pick<Watcher, 'x' | 'z' | 'yaw' | 'range' | 'stillness'>
const [BENCH_X, BENCH_Z] = placeIn(HIDE, 0, 0.1)
/** Somebody on the bench in the hide who looks at the feeder. */
const onBench = (stillness = 1): At => ({ x: BENCH_X, z: BENCH_Z, yaw: Math.atan2(BENCH_X - FEEDER.x, BENCH_Z - FEEDER.z), range: 70, stillness })
const elsewhere = (x: number): At => ({ x, z: zAt(x, -3), yaw: -Math.PI / 2, range: 70, stillness: 1 })
const still = (at: At): Watcher => ({ ...at, speedX: 0, speedZ: 0 })

/** Metres from the rectangle of the tray, 0 inside. */
const fromTray = ({ x, z }: { readonly x: number; readonly z: number }): number => {
  const [a, b] = localOf(FEEDER, x, z)
  return Math.hypot(Math.max(0, Math.abs(a) - TRAY.halfA), Math.max(0, Math.abs(b) - TRAY.halfB))
}
/** So close to the tray it is there to eat, metres. Who only passes by may stop there too, but not for so many seconds. */
const AT_TRAY = 1.4
const A_MEAL = 14.5
const A_SMALL_MEAL = 8
const goesToTray = ({ legs, look }: Animal): boolean => {
  let place: { readonly x: number; readonly z: number } | undefined
  let seconds = 0
  for (const leg of legs) {
    if (leg.type === 'move') place = leg.points.at(-1)!.at
    else if (place && fromTray(place) < AT_TRAY) seconds += leg.seconds
  }
  return seconds > (/^(roe|fawn|boar|piglet|hare)/.test(look) ? A_MEAL : A_SMALL_MEAL)
}

interface Visit { readonly wildlife: Wildlife; readonly watcher: At; readonly seed: number }
/** So many visits to the feeder, of those that come by. */
const visits = (kind: AnimalKind, season: Season, most: number, watcher = onBench()): readonly Visit[] => {
  const found: Visit[] = []
  for (let seed = 1; seed < 60 && found.length < most; seed++) {
    const wildlife = new Wildlife(habitat, createRandom(seed))
    if (wildlife.summon(kind, season, wildlife.sceneAt(watcher)) && wildlife.animals.some(goesToTray)) found.push({ wildlife, watcher, seed })
  }
  return found
}
const live = ({ wildlife, watcher }: Visit, seconds: number, look: (animal: Animal, time: number) => void = () => undefined, dt = 1 / 20): void => {
  for (let t = 0; t < seconds; t += dt) {
    wildlife.step(dt, watcher)
    for (const animal of wildlife.animals) look(animal, t)
  }
}

describe('who comes to the feeder', () => {
  const near = still(onBench())

  it('are those that eat hay and maize, half as often again as elsewhere', () => {
    for (const kind of GUESTS) expect(appetite(kind, near), kind).toBe(1.5)
    for (const kind of ['fox', 'hedgehog', 'woodpecker', 'kingfisher', 'mallards', 'cranes', 'geese', 'buzzard'] as const) expect(appetite(kind, near), kind).toBe(1)
  })

  it('do not know of it where the walk begins, along the stream, and below a camera on its flight', () => {
    const far = [still({ ...onBench(), x: START.x, z: zAt(START.x, START.distance) }), still(elsewhere(-14)), still(elsewhere(66)), { ...near, isCamera: true }]
    // Not one random number more than before: every other visit would be another one.
    const nobody = () => { throw new Error('This is no place for a feeder') }
    for (const watcher of far) for (const kind of GUESTS) {
      expect(appetite(kind, watcher), kind).toBe(1)
      expect(new Guests().plan(kind, { habitat, watcher, isFrozen: false, random: nobody } as Scene, 'autumn')).toBeNull()
    }
  })

  it('come more often while somebody is near it, and about every second time to the tray', () => {
    const HOURS = 5
    // No tree is to be seen from the bench that a squirrel could come down on its usual way: all of them go to the tray, and do not count here.
    const canChoose = (kind: AnimalKind): boolean => (GUESTS as readonly AnimalKind[]).includes(kind) && kind !== 'squirrel'
    interface Count { readonly guests: number; readonly atTray: number; readonly others: number }
    const count = (watcher: At, seed: number): Count => {
      const wildlife = new Wildlife(habitat, createRandom(seed))
      wildlife.configure({ season: 'lateAutumn', weather: 'overcast' })
      let [guests, atTray, others, here]: [number, number, number, readonly AnimalKind[]] = [0, 0, 0, []]
      const known = new Set<number>()
      for (let t = 0; t < HOURS * 3600; t += 1 / 5) {
        wildlife.step(1 / 5, watcher)
        const { kinds, animals } = wildlife
        const fresh = kinds.filter((kind) => !here.includes(kind))
        guests += fresh.filter(canChoose).length
        others += fresh.filter((kind) => !(GUESTS as readonly AnimalKind[]).includes(kind)).length
        // The first of a group stands for all of them.
        const [first] = animals.filter(({ id }) => !known.has(id))
        if (fresh.some(canChoose) && first && goesToTray(first)) atTray++
        for (const { id } of animals) known.add(id)
        here = kinds
      }
      return { guests, atTray, others }
    }
    const average = (all: readonly Count[]): Count => ({ guests: mean(all.map(({ guests }) => guests)), atTray: mean(all.map(({ atTray }) => atTray)), others: mean(all.map(({ others }) => others)) })
    const [here, there] = [average([1, 2, 3].map((seed) => count(onBench(), seed))), average([66, 150, 560].map((x, n) => count(elsewhere(x), n + 1)))]
    expect(here.guests / there.guests).toBeGreaterThan(1.3)
    expect(here.guests / there.guests).toBeLessThan(1.75)
    expect(here.atTray / here.guests).toBeGreaterThan(0.38)
    expect(here.atTray / here.guests).toBeLessThan(0.62)
    expect(there.atTray).toBe(0)
    // A fox or a woodpecker does not care for hay.
    expect(here.others / there.others).toBeGreaterThan(0.75)
    expect(here.others / there.others).toBeLessThan(1.25)
  }, 60_000)
})

describe('a visit to the tray', () => {
  const ALL = [['roeDeer', 'lateAutumn'], ['roeDeer', 'summer'], ['wildBoar', 'autumn'], ['hare', 'winter'], ['squirrel', 'autumn'], ['tits', 'winter'], ['blackbird', 'spring'], ['jay', 'autumn'], ['bullfinches', 'winter']] as const

  it.each(ALL)('%s in %s: begins and ends out of sight, and lasts long enough to watch them eat', (kind, season) => {
    const all = visits(kind, season, 5)
    expect(all.length).toBe(5)
    const meals: number[] = []
    for (const visit of all) {
      const eyes = still(visit.watcher)
      const known = new Set<number>()
      const last = new Map<number, Animal>()
      const eaten = new Map<number, number>()
      live(visit, 300, (animal) => {
        const { id, position, before, action } = animal
        // The first picture of it is the one from where it set out.
        if (!known.has(id) && kind !== 'squirrel') expect(canSee(eyes, before), `seed ${visit.seed}`).toBe(false)
        known.add(id)
        last.set(id, animal)
        if (fromTray(position) < AT_TRAY && ['feed', 'graze', 'peck', 'sit'].includes(action)) eaten.set(id, (eaten.get(id) ?? 0) + 1 / 20)
      })
      expect(visit.wildlife.animals.filter(({ position }) => canSee(eyes, position) && levelDistance(position, visit.watcher) < TOO_FAR_TO_TELL), `seed ${visit.seed}`).toEqual([])
      meals.push(Math.max(0, ...eaten.values()))
      expect(Math.max(0, ...eaten.values()), `seed ${visit.seed}`).toBeGreaterThan(5)
    }
    // Birds and squirrels are soon full, the others feed for about half a minute.
    if (['roeDeer', 'wildBoar', 'hare'].includes(kind)) {
      expect(mean(meals)).toBeGreaterThan(20)
      expect(mean(meals)).toBeLessThan(42)
    }
  }, 60_000)

  it.each([['roeDeer', 'winter'], ['roeDeer', 'summer'], ['wildBoar', 'lateAutumn'], ['wildBoar', 'summer']] as const)('%s in %s stand beside the tray with their heads to it, not in the posts', (kind, season) => {
    let atTray = 0
    for (const visit of visits(kind, season, 6)) {
      const places = new Map<number, Animal>()
      live(visit, 120, (animal) => { if (animal.action === 'feed') places.set(animal.id, animal) })
      expect(places.size, `seed ${visit.seed}`).toBeGreaterThan(0)
      for (const { position, forward, scale } of places.values()) {
        atTray++
        const away = levelDistance(position, FEEDER)
        // Straight at the middle of the tray, or a little beside it.
        expect(((FEEDER.x - position.x) * forward.x + (FEEDER.z - position.z) * forward.z) / away, `seed ${visit.seed}`).toBeGreaterThan(0.8)
        // From the rump to the shoulders nothing of the feeder is in the body.
        for (const along of [-0.5, -0.2, 0.1, 0.35]) expect(fromTray({ x: position.x + forward.x * along * scale, z: position.z + forward.z * along * scale }), `seed ${visit.seed}`).toBeGreaterThan(0.12)
        // Two of them do not stand in each other.
        for (const other of places.values()) if (other.position !== position) expect(levelDistance(other.position, position)).toBeGreaterThan(0.6)
      }
    }
    expect(atTray).toBeGreaterThan(8)
  }, 60_000)

  it.each([['roeDeer', 'autumn'], ['roeDeer', 'summer'], ['wildBoar', 'spring'], ['hare', 'spring']] as const)('%s in %s keep to free ground all the way', (kind, season) => {
    for (const visit of visits(kind, season, 6)) live(visit, 150, ({ position: { x, y, z }, before, look, scale }) => {
      // In the forest a shoulder may brush a trunk, as everywhere, but not a post of the feeder.
      const room = fromTray({ x, z }) < 4 ? HALF_WIDTH[look]! * scale : 0
      expect(habitat.isFree(x, z, room), `seed ${visit.seed}: ${localOf(FEEDER, x, z).map((v) => v.toFixed(2)).join()}`).toBe(true)
      expect(levelDistance({ x, z }, before)).toBeLessThan(0.6)
      expect(Math.abs(y - terrainHeight(x, z))).toBeLessThan(0.45)
    })
  }, 60_000)

  it('is to be seen from the bench', () => {
    let [seen, all] = [0, 0]
    for (const visit of [...visits('roeDeer', 'lateAutumn', 6), ...visits('wildBoar', 'autumn', 6)]) live(visit, 90, ({ action, position }) => {
      if (action !== 'feed') return
      all++
      if (canSee(still(visit.watcher), position) && isInSight({ habitat, watcher: still(visit.watcher) }, position)) seen++
    }, 1 / 4)
    expect(seen / all).toBeGreaterThan(0.95)
  })

  it('is over when somebody walks up to them', () => {
    const [visit] = visits('roeDeer', 'winter', 1)
    let isFeeding = false
    live(visit!, 60, ({ action }) => { isFeeding ||= action === 'feed' })
    expect(isFeeding).toBe(true)
    const again = visits('roeDeer', 'winter', 1)[0]!
    for (let t = 0; t < 60 && !again.wildlife.animals.some(({ action }) => action === 'feed'); t += 1 / 20) again.wildlife.step(1 / 20, again.watcher)
    let place = { x: again.watcher.x, z: again.watcher.z }
    let hasRun = false
    for (let t = 0; t < 8; t += 1 / 20) {
      const way = levelDistance(place, FEEDER)
      place = { x: place.x + ((FEEDER.x - place.x) / way) * 0.1, z: place.z + ((FEEDER.z - place.z) / way) * 0.1 }
      again.wildlife.step(1 / 20, { ...again.watcher, ...place, stillness: 0 })
      hasRun ||= again.wildlife.animals.some(({ action }) => action === 'run')
    }
    expect(hasRun).toBe(true)
  })

  it('leads through no wall of the hide and not below the tray, however small somebody is', () => {
    /** Inside of what was built, metres. Corners may be cut a little. */
    const isInside = ({ x, z }: { readonly x: number; readonly z: number }): boolean => {
      const [[a, b], [ha, hb]] = [localOf(FEEDER, x, z), localOf(HIDE, x, z)]
      return (Math.abs(a) < TRAY.halfA - 0.1 && Math.abs(b) < TRAY.halfB - 0.1) || (Math.abs(ha) < 1 && hb > -0.35 && hb < 0.95)
    }
    /** Every ten centimetres of a way over the ground. */
    const steps = (leg: Leg) => (leg.type !== 'move' || leg.gait === 'fly' || leg.gait === 'climb' ? [] : leg.points.slice(1).flatMap(({ at }, n) => {
      const from = leg.points[n]!.at
      const count = Math.ceil(levelDistance(from, at) / 0.1)
      return Array.from({ length: count }, (_, k) => ({ x: from.x + ((at.x - from.x) * k) / count, z: from.z + ((at.z - from.z) * k) / count }))
    }))
    const places = [onBench(), onBench(0), { ...onBench(0), x: 4, z: -24, yaw: 0.9 }, { ...onBench(0), x: -4, z: -38, yaw: -2 }]
    for (const kind of ['hare', 'fox', 'blackbird', 'hedgehog', 'squirrel', 'roeDeer', 'wildBoar'] as const) {
      const through = places.flatMap((watcher, n) => Array.from({ length: 60 }, (_, seed) => {
        const wildlife = new Wildlife(habitat, createRandom(seed + 1))
        wildlife.summon(kind, 'spring', wildlife.sceneAt(watcher))
        return wildlife.animals.some(({ legs }) => legs.some((leg) => steps(leg).some(isInside))) ? [`place ${n}, seed ${seed + 1}`] : []
      }).flat())
      expect(through, kind).toEqual([])
    }
  }, 60_000)

  it('brings no squirrel down a tree right beside somebody', () => {
    const random = createRandom(3)
    let visits = 0
    for (const tree of trunksNear({ habitat } as Scene, FEEDER, [1.5, 12])) for (let n = 0; n < 12; n++) {
      const [turn, watcher] = [random() * Math.PI * 2, onBench(0)]
      const here = still({ ...watcher, x: tree.x + Math.cos(turn) * 1.2, z: tree.z + Math.sin(turn) * 1.2 })
      const visit = squirrelAtTray({ habitat, watcher: here, random, isFrozen: false }, 'autumn')
      if (!visit) continue
      visits++
      expect(Math.min(...visit.trunks.map((trunk) => levelDistance(trunk, here)))).toBeGreaterThan(3)
    }
    expect(visits).toBeGreaterThan(20)
  })

  it('is no way out for fawns: they do not come without their mother', () => {
    // Close to the tray there is only room for the small one: it takes 24 cm in a bend, a doe 25 cm where she stands.
    const narrow = Object.create(habitat, { isFree: { value: (x: number, z: number, room: number) => habitat.isFree(x, z, room) && (fromTray({ x, z }) > 2 || room < 0.245) } }) as Habitat
    const looks = [['roeDoe', 1], ['fawn', 0.55]] as const
    let together = 0
    for (let seed = 1; seed < 40; seed++) {
      const plan = (land: Habitat) => atTray({ habitat: land, watcher: still(onBench()), random: createRandom(seed), isFrozen: false }, 'roeDeer', { looks, gap: 2 })
      expect(plan(narrow), `seed ${seed}`).toBeNull()
      if (plan(habitat)?.length === 2) together++
    }
    expect(together).toBeGreaterThan(5)
  })

  it('is not planned while somebody stands at the tray', () => {
    const [x, z] = placeIn(FEEDER, 0, -1.6)
    expect(visits('roeDeer', 'autumn', 1, { ...onBench(0), x, z })).toEqual([])
  })

  it('does not hold up the picture with plans', () => {
    let looks = 0
    const counting = Object.create(habitat, { isFree: { value: (x: number, z: number, room: number) => { looks++; return habitat.isFree(x, z, room) } } }) as Habitat
    for (const kind of GUESTS) for (const season of ['winter', 'summer'] as const) for (let seed = 1; seed < 60; seed++) {
      const wildlife = new Wildlife(counting, createRandom(seed))
      looks = 0
      wildlife.summon(kind, season, wildlife.sceneAt(onBench()))
      expect(looks, `${kind}, seed ${seed}`).toBeLessThan(MOST_LOOKS)
    }
  })
})
