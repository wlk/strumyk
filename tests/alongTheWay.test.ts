import { beforeAll, describe, expect, it } from 'vitest'
import { SEASONS, type Season } from '../src/config/settings'
import { mean } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { planFlight } from '../src/game/flyover/flight'
import { alongTheWay } from '../src/sim/fauna/alongTheWay'
import { Habitat } from '../src/sim/fauna/habitat'
import type { Animal } from '../src/sim/fauna/route'
import { isInSight } from '../src/sim/fauna/sight'
import { canSee, type Standpoint } from '../src/sim/fauna/watcher'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { isOnCliff } from '../src/world/canyon'
import { createLayout } from '../src/world/layout'
import { stillLevel } from '../src/world/pools'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

/** Animals that the camera of the flight over the forest meets on its way. */

const STEP = 1 / 20
/** How far one sees through the clear air of the flight, and how near somebody is noticed from up there, metres. */
const [RANGE, NEAR] = [78, 48]
/** They cut corners: so far they get over the edge of a wall or onto its foot, metres. */
const CUTS = 0.25
/** In the air there is another rule for them, and they belong to somebody else: see `skyLife.test.ts`. */
const HIGH: ReadonlySet<string> = new Set(['crane', 'craneYoung', 'goose', 'buzzard', 'buzzardPale'])
const layout = createLayout()
const flight = planFlight(layout)
/** When it turns round at the spring, seconds after its beginning. */
const TURNS = Array.from({ length: 460 }, (_, t) => t).reduce((best, t) => (flight.poseAt(t).x < flight.poseAt(best).x ? t : best))
let habitat: Habitat

beforeAll(() => {
  habitat = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight, surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? stillLevel(x) : null),
  })
})

interface Seen { readonly animals: readonly Animal[]; readonly camera: Standpoint; readonly time: number; readonly isKnown: (animal: Animal) => boolean }

const cameraAt = (time: number): Standpoint => {
  const { x, y, z, yaw } = flight.poseAt(time)
  return { x, z, yaw, eye: y, range: RANGE, isCamera: true, passes: flight.passes }
}
/** From so many seconds after its beginning to so many. It jumps there in the dark. */
const fly = (season: Season, from: number, to: number, look: (seen: Seen) => void, seed = 1): void => {
  const wildlife = new Wildlife(habitat, createRandom(seed))
  wildlife.configure({ season, weather: 'clear' })
  wildlife.populate(season, wildlife.sceneAt(cameraAt(from)))
  const known = new Set(wildlife.animals.map(({ id }) => id))
  for (let time = from; time < to; time += STEP) {
    const camera = cameraAt(time)
    wildlife.step(STEP, camera)
    look({ animals: wildlife.animals, camera, time, isKnown: ({ id }) => known.has(id) })
    wildlife.animals.forEach(({ id }) => known.add(id))
  }
}
const away = ({ x, z }: Standpoint, { position }: Animal): number => Math.hypot(position.x - x, position.z - z)
const isInView = (camera: Standpoint, { position }: Animal): boolean => canSee(camera, position) && isInSight({ habitat, watcher: { ...camera, speedX: 0, speedZ: 0 } }, position)
/** For how much of the time somebody is near enough to be noticed, 0..1, and who that is. */
const meetings = (season: Season, stretches: readonly (readonly [from: number, to: number])[]): { readonly share: number; readonly looks: ReadonlySet<string> } => {
  let [moments, met] = [0, 0]
  const looks = new Set<string>()
  for (const [from, to] of stretches) fly(season, from, to, ({ animals, camera }) => {
    const now = animals.filter((animal) => away(camera, animal) < NEAR && isInView(camera, animal))
    moments++
    if (now.length > 0) met++
    now.forEach(({ look }) => looks.add(look))
  }, from + 7)
  return { share: met / moments, looks }
}

describe('animals beside the way of the flight', () => {
  it.each(SEASONS)('are in view for more than half of the time, in %s', (season) => {
    const { share, looks } = meetings(season, [[0, 70], [130, 195], [262, 330], [340, 440]])
    expect(share).toBeGreaterThan(0.55)
    expect(looks.size).toBeGreaterThan(4)
  })

  it('are there again soon after the camera has turned round at the spring', () => {
    const shares = [1, 2, 3, 4].map((seed) => {
      let [moments, met] = [0, 0]
      fly('spring', TURNS - 20, TURNS + 40, ({ animals, camera, time }) => {
        if (time < TURNS + 6) return
        moments++
        if (animals.some((animal) => away(camera, animal) < NEAR && isInView(camera, animal))) met++
      }, seed)
      return met / moments
    })
    expect(mean(shares)).toBeGreaterThan(0.2)
  })

  it('stand where it sees them, also where it leaves the stream and looks up at the mountain', () => {
    const isBeside = ({ position: { x } }: Animal): boolean => x > 5 && x < 75
    for (const [name, from, to] of [['up', TURNS - 150, TURNS - 90], ['down', TURNS + 80, TURNS + 132]] as const) {
      /** For how long each of them was seen, seconds. */
      const seen = new Map<string, number>()
      for (const seed of [1, 2, 3, 4, 5, 6]) fly('lateAutumn', from, to, ({ animals, camera, isKnown }) => {
        for (const animal of animals) if (!HIGH.has(animal.look) && animal.action !== 'fly') {
          const who = `${seed} ${animal.id}`
          if (!isKnown(animal) && isBeside(animal)) seen.set(who, 0)
          if (seen.has(who) && away(camera, animal) < NEAR && isInView(camera, animal)) seen.set(who, seen.get(who)! + STEP)
        }
      }, seed)
      const long = [...seen.values()].filter((seconds) => seconds > 2)
      expect(seen.size, name).toBeGreaterThan(5)
      expect(long.length / seen.size, `on the way ${name}`).toBeGreaterThan(0.8)
    }
  })

  it('never turn up where somebody could see it', () => {
    for (const [from, to] of [[0, 120], [150, 300], [400, flight.seconds + 20]] as const) {
      fly('autumn', from, to, ({ animals, camera, time, isKnown }) => {
        for (const animal of animals) if (!isKnown(animal) && !HIGH.has(animal.look)) {
          expect(isInView(camera, animal), `${animal.look} ${away(camera, animal).toFixed(0)} m away after ${time.toFixed(0)} s`).toBe(false)
        }
      })
    }
  })

  it('never vanish in front of the camera', () => {
    for (const [from, to] of [[0, 120], [200, 262], [420, flight.seconds + 20]] as const) {
      let before: readonly Animal[] = []
      fly('winter', from, to, ({ animals, camera, time }) => {
        const here = new Set(animals.map(({ id }) => id))
        for (const animal of before) if (!here.has(animal.id) && !HIGH.has(animal.look) && away(camera, animal) < 32) {
          expect(isInView(camera, animal), `${animal.look} ${away(camera, animal).toFixed(0)} m away after ${time.toFixed(0)} s`).toBe(false)
        }
        before = animals
      })
    }
  })

  it('bring all of their group along, also to the side of a hill, and everybody has somewhere to go', () => {
    const wildlife = new Wildlife(habitat, createRandom(5))
    for (const kind of ['roeDeer', 'wildBoar', 'hare', 'fox'] as const) {
      let [groups, members, still] = [0, 0, 0]
      for (let time = 5; time < flight.seconds; time += 3) for (const tried of [0, 9]) {
        const scene = { ...wildlife.sceneAt(cameraAt(time)), isDark: true }
        const group = alongTheWay(scene, kind, 'autumn', [18, 66], tried)
        if (!group) continue
        groups++
        members += group.length
        still += group.filter(({ legs }) => !legs.some(({ type }) => type === 'move')).length
      }
      expect(groups, kind).toBeGreaterThan(15)
      expect(still, `${still} of ${members}, ${kind}`).toBe(0)
    }
  })

  it('are there from the first picture on', () => {
    for (const season of SEASONS) {
      let first: Seen | null = null
      fly(season, 0, 1, (seen) => { first ??= seen })
      expect(first!.animals.length, season).toBeGreaterThan(0)
    }
  })

  it('stand on the ground, and not on the walls of the canyon', () => {
    for (const [season, seed] of [['spring', 1], ['lateAutumn', 1], ['lateAutumn', 2], ['summer', 3]] as const) {
      fly(season, 170, 280, ({ animals }) => {
        for (const { look, position: { x, y, z }, action } of animals) {
          if (['fly', 'glide', 'climb', 'cling', 'perch', 'swim', 'float'].includes(action)) continue
          expect(isOnCliff(x, z, -CUTS), `${look} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(false)
          expect(Math.abs(y - habitat.heightAt(x, z)), look).toBeLessThan(0.6)
        }
      }, seed)
    }
  })

  it('are left behind soon, and never make a crowd', () => {
    let most = 0
    fly('lateAutumn', 0, flight.seconds, ({ animals }) => { most = Math.max(most, animals.length) })
    expect(most).toBeGreaterThan(5)
    expect(most).toBeLessThan(26)
  })

  it('do not come for somebody on foot', () => {
    const wildlife = new Wildlife(habitat, createRandom(4))
    wildlife.configure({ season: 'summer', weather: 'clear' })
    let most = 0
    for (let time = 0; time < 60; time += STEP) {
      const x = 300 - 1.5 * time
      wildlife.step(STEP, { x, z: zAt(x, 0), yaw: Math.PI / 2, range: RANGE })
      most = Math.max(most, wildlife.animals.length)
    }
    // At most a visit or two in a minute.
    expect(most).toBeLessThan(9)
  })
})
