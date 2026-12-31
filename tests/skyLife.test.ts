import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { HABITS, SKY_BIRDS, trafficIn, type SkyBird } from '../src/config/skyBirds'
import { SEASONS, type Season, type Weather } from '../src/config/settings'
import { distance, levelDistance } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { birdAt, birdSpot, type BirdSpot, type Passage } from '../src/sim/birds/flight'
import { flockOf } from '../src/sim/birds/flocks'
import * as hunting from '../src/sim/birds/hunting'
import * as passages from '../src/sim/birds/passages'
import type { SkyWatcher } from '../src/sim/birds/passages'
import { SkyLife } from '../src/sim/birds/skyLife'
import { Habitat } from '../src/sim/fauna/habitat'
import { createLayout } from '../src/world/layout'
import { stillLevel } from '../src/world/pools'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'
import { TreeIndex } from '../src/world/woods'

const STEP = 1 / 20
/** One step of the game. */
const FRAME = 1 / 60
const EYES = 1.6
const EAST = -Math.PI / 2
const layout = createLayout()
let habitat: Habitat

beforeAll(() => {
  habitat = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight, surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? stillLevel(x) : null),
  })
})

afterEach(() => { vi.restoreAllMocks() })

type Eyes = Omit<SkyWatcher, 'speedX' | 'speedZ'>
const walkerAt = (x: number, distance = -2, yaw = EAST): Eyes => {
  const z = zAt(x, distance)
  return { x, z, y: terrainHeight(x, z) + EYES, yaw, range: 78, isCamera: false }
}
/** The camera of the flight, up the stream. */
const cameraAt = (seconds: number, from = 640): Eyes => {
  const x = from - seconds * 4.7
  return { x, z: zAt(x, 0), y: terrainHeight(x, zAt(x, 0)) + 2.6, yaw: Math.PI / 2, range: 78, isCamera: true }
}
const skyIn = (season: Season, weather: Weather = 'clear', seed = 1): SkyLife => {
  const sky = new SkyLife(habitat, createRandom(seed))
  sky.configure({ season, weather })
  return sky
}

interface Seen { readonly passage: Passage; readonly spot: BirdSpot; readonly eyes: Eyes; readonly time: number }
/** Everything that flies while somebody goes this way, a few times a second. */
const watch = (sky: SkyLife, seconds: number, way: (time: number) => Eyes, look: (seen: Seen) => void): void => {
  const spot = birdSpot()
  for (let time = 0; time < seconds; time += STEP) {
    const eyes = way(time)
    sky.step(STEP, eyes)
    for (const passage of sky.passages) for (const member of passage.members) if (birdAt(passage, member, sky.time, null, spot)) look({ passage, spot, eyes, time })
  }
}
/** In a wide picture, and more than a dot: about seven pixels of a usual screen. */
const isInPicture = ({ eyes, spot, passage: { bird } }: Seen, high = 0.6): boolean => {
  const [dx, dz] = [spot.x - eyes.x, spot.z - eyes.z]
  const distance = Math.hypot(dx, dz)
  const ahead = (dx * -Math.sin(eyes.yaw) + dz * -Math.cos(eyes.yaw)) / distance
  return HABITS[bird].span / distance > 0.0065 && ahead > Math.cos(0.75) && Math.abs(spot.y - eyes.y) < distance * high && spot.size > 0.5
}

describe('who is in the air', () => {
  it('has somebody for every season, and every kind of bird has its time', () => {
    const seen = new Set<SkyBird>()
    for (const season of SEASONS) {
      const { passing, hunting } = trafficIn({ season, weather: 'clear' })
      expect(passing.length).toBeGreaterThan(4)
      passing.forEach(([bird]) => seen.add(bird))
      Object.keys(hunting).forEach((bird) => seen.add(bird as SkyBird))
    }
    expect([...seen].toSorted()).toEqual([...SKY_BIRDS].toSorted())
  })

  it('knows no swallow in the cold months, and nobody hunts in the rain', () => {
    for (const season of ['autumn', 'lateAutumn', 'winter'] as const) {
      const { passing, hunting } = trafficIn({ season, weather: 'clear' })
      expect(passing.some(([bird]) => bird === 'swallow') || hunting.swallow).toBeFalsy()
    }
    expect(Object.values(trafficIn({ season: 'summer', weather: 'rain' }).hunting).every((count) => count === 0)).toBe(true)
  })

  it('sends only large birds and great flocks over the crowns, where small ones would not be noticed', () => {
    for (const season of SEASONS) for (const [bird, manner] of trafficIn({ season, weather: 'overcast' }).passing) {
      const { span, flock } = HABITS[bird]
      if (manner === 'over') expect(span > 0.7 || flock[0] > 15, `${bird} in ${season}`).toBe(true)
    }
  })

  it('keeps them low in mist: along the stream and between the trunks', () => {
    for (const season of SEASONS) {
      const low = (weather: Weather): number => {
        const { passing } = trafficIn({ season, weather })
        const sum = (list: typeof passing): number => list.reduce((all, [, , share]) => all + share, 0)
        return sum(passing.filter(([, manner]) => manner === 'along' || manner === 'through')) / sum(passing)
      }
      expect(low('fog'), season).toBeGreaterThan(0.85)
      expect(low('fog'), season).toBeGreaterThan(low('clear'))
    }
  })

  it('gives everybody in a flock a place of their own', () => {
    for (const bird of SKY_BIRDS) for (let seed = 1; seed < 6; seed++) {
      const { flock: [least, most], room, formation } = HABITS[bird]
      const flock = flockOf(createRandom(seed), HABITS[bird])
      expect(flock.length).toBeGreaterThanOrEqual(least)
      expect(flock.length).toBeLessThanOrEqual(most)
      expect(Math.min(...flock.map(({ behind }) => behind))).toBe(0)
      // The way of a flock is only a little above ground and crowns. Rooks used to fly up to five metres below it.
      expect(Math.min(...flock.map(({ above }) => above)), bird).toBeGreaterThan(-1.6)
      if (formation === 'cloud') continue
      flock.forEach((a, n) => flock.slice(n + 1).forEach((b) => expect(Math.hypot(a.behind - b.behind, a.aside - b.aside, a.above - b.above)).toBeGreaterThan(room * 0.4)))
    }
  })
})

describe('a flock between the trunks', () => {
  it('makes itself as narrow as its way is, and nobody drifts out of it', () => {
    for (const bird of SKY_BIRDS) for (const beside of [0.1, 0.35, 1]) for (let seed = 1; seed < 6; seed++) {
      const flock = flockOf(createRandom(seed), HABITS[bird], 0.2, beside)
      for (const { aside, drifts } of flock) expect(Math.abs(aside) + drifts, bird).toBeLessThanOrEqual(beside + 1e-9)
      // Still not one exactly behind the other.
      for (const { drifts } of flock) expect(drifts, bird).toBeGreaterThan(0.02)
    }
  })
})

describe('birds over a walk', () => {
  it('give up for a while where there is no way for them, instead of looking for one in every step', () => {
    const [sky, spy] = [skyIn('spring'), vi.spyOn(passages, 'planWay').mockReturnValue(null)]
    for (let time = 0; time < 120; time += FRAME) sky.step(FRAME, walkerAt(9))
    expect(spy.mock.calls.length).toBeGreaterThan(20)
    // More than a second between two of them on average, although somebody is due all the time.
    expect(spy.mock.calls.length).toBeLessThan(120 * 4)
  })

  it.each(SEASONS)('pass in the picture now and then, in %s', (season) => {
    let [passed, seconds] = [new Set<string>(), 0]
    for (const [n, x] of [9, -120, 330].entries()) {
      const sky = skyIn(season, 'clear', n + 1)
      watch(sky, 240, () => walkerAt(x), (seen) => {
        if (!isInPicture(seen)) return
        seconds += STEP / seen.passage.members.length
        passed = new Set([...passed, `${n} ${seen.passage.id}`])
      })
    }
    // Twelve minutes. More than these would be a zoo, and fewer nobody would notice.
    expect(passed.size).toBeGreaterThan(5)
    expect(passed.size).toBeLessThan(22)
    expect(seconds / passed.size).toBeGreaterThan(1)
  })

  it('come from where nobody sees them, and go there', () => {
    const [sky, known] = [skyIn('autumn'), new Map<string, number>()]
    watch(sky, 300, () => walkerAt(9), ({ passage: { id, track, members }, spot, eyes }) => {
      if (track.isRound) return
      const near = levelDistance(spot, eyes)
      if (near < 80) known.set(`${id} ${members.length}`, Math.max(known.get(`${id} ${members.length}`) ?? 0, spot.size))
      if (spot.size < 0.6) expect(near).toBeGreaterThan(80)
    })
    expect(known.size).toBeGreaterThan(2)
  })

  it('fly over the crowns or between them, and never into the ground', () => {
    const [index, places] = [new TreeIndex(layout.trees), [9, 212, -374, 131]]
    for (const [n, x] of places.entries()) {
      watch(skyIn('spring', 'clear', n + 3), 150, () => walkerAt(x), ({ passage, spot, eyes }) => {
        expect(spot.y).toBeGreaterThan(terrainHeight(spot.x, spot.z) + 0.15)
        // From further away nobody can tell.
        if (levelDistance(spot, eyes) > 45) return
        for (const tree of index.between(spot.x - 1, spot.x + 1)) {
          const { height, radius } = SPECIES[tree.species]!
          if (spot.y < tree.y + height * tree.scale * 0.8) expect(levelDistance(tree, spot), passage.bird).toBeGreaterThan(radius * tree.scale)
        }
      })
    }
  })

  it('call when they are near', () => {
    const [sky, voices] = [skyIn('lateAutumn'), new Set<string>()]
    for (let time = 0; time < 400; time += STEP) for (const { voice, position } of sky.step(STEP, walkerAt(9))) {
      voices.add(voice)
      expect(Math.hypot(position.x - 9, position.z - zAt(9, -2))).toBeLessThan(86)
    }
    expect(voices.size).toBeGreaterThan(1)
  })
})

describe('birds that stay', () => {
  it('hunt over the water in summer as long as somebody is near, and are gone in winter', () => {
    const sky = skyIn('summer')
    const residents = (): number => sky.passages.filter(({ track, ended }) => track.isRound && ended === null).length
    for (let time = 0; time < 10; time += STEP) sky.step(STEP, walkerAt(631, -7.5))
    expect(residents()).toBeGreaterThan(8)
    watch(sky, 40, () => walkerAt(631, -7.5), ({ passage: { track }, spot }) => {
      if (track.isRound) expect(Math.abs(streamDistance(spot.x, spot.z))).toBeLessThan(11.5)
    })
    sky.configure({ season: 'winter', weather: 'clear' })
    for (let time = 0; time < 3; time += STEP) sky.step(STEP, walkerAt(631, -7.5))
    expect(residents()).toBe(0)
    expect(sky.passages.some(({ track }) => track.isRound)).toBe(false)
  })

  it('are all there soon, and looking for their ways holds nobody up', () => {
    const [sky, spy] = [skyIn('summer'), vi.spyOn(hunting, 'huntOver')]
    const residents = (): readonly Passage[] => sky.passages.filter(({ track }) => track.isRound)
    let seconds = 0
    for (; seconds < 20 && residents().length < 9; seconds += FRAME) sky.step(FRAME, walkerAt(520))
    // Swallows and nobody else: a lake in a forest is no harbour.
    for (let time = 0; time < 5; time += FRAME) sky.step(FRAME, walkerAt(520))
    expect(residents().map(({ bird }) => bird)).toEqual(Array.from({ length: 9 }, () => 'swallow'))
    expect(seconds).toBeLessThan(8)
    // One way at a time, and most of them are found at once.
    expect(spy.mock.calls.length).toBeLessThan(30)
    // Now they only fly.
    spy.mockClear()
    for (let time = 0; time < 5; time += FRAME) sky.step(FRAME, walkerAt(520))
    expect(spy).not.toHaveBeenCalled()
  })

  it('are fewer when the weather gets worse, and as many as before when it gets better', () => {
    const sky = skyIn('summer')
    const residents = (): number => sky.passages.filter(({ track, ended }) => track.isRound && ended === null).length
    const stay = (seconds: number): void => { for (let time = 0; time < seconds; time += STEP) sky.step(STEP, walkerAt(631, -7.5)) }
    stay(25)
    const fine = residents()
    sky.configure({ season: 'summer', weather: 'fog' })
    stay(3)
    expect(residents()).toBeLessThan(fine)
    expect(residents()).toBeGreaterThan(0)
    sky.configure({ season: 'summer', weather: 'clear' })
    stay(25)
    expect(residents()).toBe(fine)
  })

  it('are left behind by somebody who walks away', () => {
    const sky = skyIn('summer')
    for (let time = 0; time < 5; time += STEP) sky.step(STEP, walkerAt(131))
    expect(sky.passages.some(({ track }) => track.isRound)).toBe(true)
    for (let time = 0; time < 5; time += STEP) sky.step(STEP, walkerAt(430))
    expect(sky.passages.some(({ track }) => track.isRound)).toBe(false)
  })
})

describe('birds and faces', () => {
  it('give way to whoever stands in their way, most of them softly', () => {
    const fastest = [1, 2, 3, 4, 5].flatMap((seed) => {
      const sky = skyIn('summer', 'clear', seed)
      for (let time = 0; time < 5; time += STEP) sky.step(STEP, walkerAt(631, -7.5))
      return sky.passages.filter(({ track }) => track.isRound).map((swallow) => {
        const [free, polite] = [birdSpot(), birdSpot()]
        birdAt(swallow, swallow.members[0]!, sky.time + 3, null, free)
        const face = { x: free.x + 0.1, y: free.y - 0.2, z: free.z, room: 2.4 }
        let [before, most]: [BirdSpot | null, number] = [null, 0]
        for (let t = 2; t < 4; t += 1 / 60) {
          birdAt(swallow, swallow.members[0]!, sky.time + t, face, polite)
          expect(distance(polite, face)).toBeGreaterThan(2)
          if (before) most = Math.max(most, distance(polite, before))
          before = { ...polite }
        }
        return most
      })
    }).toSorted((a, b) => a - b)
    expect(fastest.length).toBeGreaterThan(20)
    // About twice as fast as it flies. Only who comes straight at the face in a bend has to dart aside.
    expect(fastest[Math.floor(fastest.length / 2)]).toBeLessThan(0.33)
  })
})

describe('birds of the flight', () => {
  it.each([['spring', 640], ['summer', 440], ['autumn', 250], ['lateAutumn', 60], ['winter', -110]] as const)('are in the picture most of the time, in %s', (season, from) => {
    const sky = skyIn(season)
    const windows = new Set<number>()
    watch(sky, 36, (time) => cameraAt(time, from), (seen) => { if (isInPicture(seen, 0.5)) windows.add(Math.floor(seen.time / 3)) })
    // Of twelve windows of three seconds.
    expect(windows.size).toBeGreaterThan(6)
  })
})
