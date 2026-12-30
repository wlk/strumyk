import { beforeAll, describe, expect, it } from 'vitest'
import { SEASONS, type Season } from '../src/config/settings'
import { levelDistance } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { Habitat } from '../src/sim/fauna/habitat'
import type { Animal } from '../src/sim/fauna/route'
import { isInSight } from '../src/sim/fauna/sight'
import { canSee, type Watcher } from '../src/sim/fauna/watcher'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { createLayout } from '../src/world/layout'
import { START } from '../src/world/places'
import { bankHeight, bedHeight, halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

const STEP = 1 / 60
/** Half of what an upright phone shows, radians: the narrowest view there is. */
const NARROW = 0.43
/** Places the search may look at while the game loads. A thousand take about a tenth of a millisecond. */
const MOST_LOOKS = 12_000
const layout = createLayout()
let habitat: Habitat

beforeAll(() => {
  habitat = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight,
    surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? bedHeight(x) + Math.min(0.3, bankHeight(x) * 0.6) : null),
  })
})

type Place = Pick<Watcher, 'x' | 'z' | 'yaw'>
const start: Place = { x: START.x, z: zAt(START.x, START.distance), yaw: START.yaw }
const watcherAt = (place: Place): Watcher => ({ ...place, speedX: 0, speedZ: 0, range: 52 })
/** Angle between the middle of the picture and somebody, radians. */
const aside = ({ x, z, yaw }: Place, at: { x: number; z: number }): number =>
  Math.acos(((at.x - x) * -Math.sin(yaw) + (at.z - z) * -Math.cos(yaw)) / levelDistance(at, { x, z }))

const open = (season: Season, place = start, isFrozen = false, seed = 4711): Wildlife | null => {
  const wildlife = new Wildlife(habitat, createRandom(seed))
  return wildlife.open(season, wildlife.sceneAt({ ...place, range: 52 }, isFrozen)) ? wildlife : null
}
/** Everything the first animal does, in turn, with the seconds at which it begins. */
const play = (wildlife: Wildlife, seconds: number, way: (t: number) => Place = () => start, look: (animal: Animal, t: number) => void = () => undefined): readonly (readonly [action: Animal['action'], at: number])[] => {
  const [first] = wildlife.animals
  const deeds: (readonly [Animal['action'], number])[] = []
  for (let t = 0; t < seconds; t += STEP) {
    wildlife.step(STEP, { ...way(t), range: 52 })
    for (const animal of wildlife.animals) look(animal, t)
    const now = wildlife.animals.find(({ id }) => id === first!.id)
    if (now && now.action !== deeds.at(-1)?.[0]) deeds.push([now.action, t])
  }
  return deeds
}

describe('the beginning of a walk', () => {
  it.each(SEASONS)('%s: a deer is there from the first picture, in the middle of the view and with nothing in front of it', (season) => {
    const wildlife = open(season)!
    const [deer] = wildlife.animals
    expect(deer!.look).toMatch(/^roe/)
    expect(deer!.action).toBe('graze')
    expect(deer!.speed).toBe(0)
    expect(levelDistance(deer!.position, start)).toBeGreaterThan(10)
    expect(levelDistance(deer!.position, start)).toBeLessThan(18)
    expect(aside(start, deer!.position)).toBeLessThan(NARROW)
    expect(isInSight({ habitat, watcher: watcherAt(start) }, deer!.position)).toBe(true)
  })

  it('it feeds, looks up at the player, feeds again, walks on and is gone after a while', () => {
    const wildlife = open('lateAutumn')!
    let last = 0
    const deeds = play(wildlife, 150, undefined, (_, t) => { last = t })
    expect(deeds.slice(0, 5).map(([action]) => action)).toEqual(['graze', 'watch', 'graze', 'watch', 'walk'])
    expect(deeds[1]![1]).toBeGreaterThan(2)
    expect(deeds[1]![1]).toBeLessThan(8)
    // Long enough to be found, short enough to be a beginning.
    expect(last).toBeGreaterThan(20)
    expect(last).toBeLessThan(120)
    expect(wildlife.animals).toHaveLength(0)
  })

  it('it stays in view for most of the scene', () => {
    const wildlife = open('lateAutumn')!
    const [first] = wildlife.animals
    let seen = 0
    play(wildlife, 25, undefined, ({ id, position }) => { if (id === first!.id && canSee(watcherAt(start), position) && aside(start, position) < 0.75) seen += STEP })
    expect(seen).toBeGreaterThan(18)
  })

  it('it walks somewhere and not in circles', () => {
    for (const season of SEASONS) {
      const wildlife = open(season)!
      const [{ id, position: from }] = wildlife.animals as [Animal]
      let straightest = Infinity
      play(wildlife, 24, undefined, (animal) => { if (animal.id === id && animal.travelled > 6) straightest = Math.min(straightest, levelDistance(animal.position, from) / animal.travelled) })
      expect(straightest, season).toBeGreaterThan(0.65)
    }
  })

  it('it looks up at once when the player begins to move', () => {
    const moving = (t: number): Place => ({ ...start, x: start.x - t * 1.2 })
    const [, [action, at]] = play(open('lateAutumn')!, 5, moving) as [unknown, [string, number]]
    expect(action).toBe('watch')
    expect(at).toBeLessThan(1.2)
  })

  it('it looks up from its second meal as well', () => {
    const moving = (t: number): Place => ({ ...start, x: start.x - Math.max(0, t - 9) * 1.2 })
    const looks = play(open('lateAutumn')!, 12, moving).filter(([action]) => action === 'watch')
    expect(looks).toHaveLength(2)
    expect(looks[1]![1]).toBeLessThan(10.2)
  })

  it('even a shy one stays while the player walks past or back', () => {
    for (let seed = 1; seed <= 25; seed++) for (const way of [-1, 1]) {
      const passing = (t: number): Place => ({ ...start, x: start.x - t * 0.6, z: start.z + way * t * 1.9 })
      expect(play(open('spring', start, false, seed)!, 3, passing).map(([action]) => action), `seed ${seed}`).not.toContain('run')
    }
  })

  it('it looks at somebody who walks up to it for a moment, and then runs away', () => {
    const wildlife = open('spring')!
    const { position } = wildlife.animals[0]!
    const length = levelDistance(position, start)
    const toward = (t: number): Place => {
      const done = Math.min(1, (t * 2) / length)
      return { ...start, x: start.x + (position.x - start.x) * done, z: start.z + (position.z - start.z) * done }
    }
    const deeds = play(wildlife, 8, toward)
    const [looks, runs] = [deeds.find(([action]) => action === 'watch'), deeds.find(([action]) => action === 'run')]
    expect(runs![1] - looks![1]).toBeGreaterThan(1.5)
  })

  it('nobody walks through trunks, sinks into the ground or jumps', () => {
    for (const season of SEASONS) play(open(season)!, 90, undefined, ({ position, before }) => {
      expect(levelDistance(position, before)).toBeLessThan(0.3)
      const above = position.y - terrainHeight(position.x, position.z)
      expect(above).toBeGreaterThan(-0.25)
      expect(above).toBeLessThan(0.45)
      expect(habitat.trees.between(position.x - 1, position.x + 1).some((tree) => tree.species === 0 && levelDistance(tree, position) < 0.27 * tree.scale)).toBe(false)
    })
  })

  it('nobody wades through a frozen stream', () => {
    const wildlife = open('winter', start, true)!
    play(wildlife, 20, undefined, ({ position }) => expect(habitat.depthAt(position.x, position.z)).toBeLessThan(0.1))
  })
})

describe('a walk that goes on somewhere else', () => {
  it('mostly begins with a deer as well, never with one that nobody can see, and is not held up by the search', () => {
    // Counted instead of timed: the same on every computer, however busy it is.
    let looks = 0
    const counting = Object.create(habitat, { isFree: { value: (x: number, z: number, room: number) => { looks++; return habitat.isFree(x, z, room) } } }) as Habitat
    const [places, found] = [50, [] as Animal[]]
    for (let n = 0; n < places; n++) {
      const x = -440 + n * 21.3
      const place: Place = { x, z: zAt(x, n % 2 ? 3 : -3), yaw: (n * 2.4) % (Math.PI * 2) }
      const wildlife = new Wildlife(counting, createRandom(1))
      looks = 0
      const isThere = wildlife.open('autumn', wildlife.sceneAt({ ...place, range: 52 }))
      expect(looks).toBeLessThan(MOST_LOOKS)
      if (!isThere) continue
      const [deer] = wildlife.animals
      found.push(deer!)
      expect(aside(place, deer!.position)).toBeLessThan(NARROW)
      expect(isInSight({ habitat, watcher: watcherAt(place) }, deer!.position)).toBe(true)
    }
    expect(found.length).toBeGreaterThan(places * 0.8)
  })
})
