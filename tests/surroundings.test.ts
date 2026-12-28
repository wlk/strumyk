import { describe, expect, it } from 'vitest'
import { Gusts } from '../src/audio/surroundings/gusts'
import { HAPPENINGS, Happenings, type HappeningName } from '../src/audio/surroundings/happenings'
import { landAt } from '../src/audio/surroundings/land'
import { MURMURS, type MurmurName } from '../src/audio/surroundings/murmurs'
import type { Around } from '../src/audio/surroundings/around'
import { targetEnvironment } from '../src/config/environment'
import { DEFAULT_SETTINGS, SEASONS, weathersOf, type Season, type Settings, type Weather } from '../src/config/settings'
import { clamp01 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { extentOf, PLACES, type PlaceName } from '../src/world/places'
import { FALLS, halfWidth, zAt } from '../src/world/stream'

interface Scene extends Partial<Settings> { readonly place?: PlaceName; readonly x?: number; /** Metres from the edge of the water. */ readonly fromWater?: number; readonly gust?: number; readonly onFoot?: boolean; readonly sky?: number; readonly crowns?: number }

const middleOf = (name: PlaceName): number => { const [from, to] = extentOf(name); return Number.isFinite(from) && Number.isFinite(to) ? (from + to) / 2 : Number.isFinite(to) ? to - 8 : from + 4 }
/** Somebody stands on the right bank of the stream and listens. */
const around = ({ place = 'floodplain', x = middleOf(place), fromWater = 5, gust, onFoot = true, sky = 1, crowns = 1, ...settings }: Scene = {}): Around => {
  const all: Settings = { ...DEFAULT_SETTINGS, season: 'lateAutumn', weather: 'overcast', ...settings }
  const env = targetEnvironment(all)
  const z = zAt(x, halfWidth(x) + fromWater)
  return {
    env, land: landAt(x, z), gust: gust ?? env.wind * 0.9, near: 1 / (1 + Math.max(0, fromWater) ** 1.5 * 0.35), speed: 0.35, lively: 0.6 * (1 - 0.6 * env.ice), onFoot, sky, crowns,
    wetTrees: env.treeWetTarget, insects: all.season === 'summer' ? clamp01(all.weather === 'clear' ? 1 : all.weather === 'overcast' ? 0.6 : 0) : 0,
  }
}
const level = (name: MurmurName, scene?: Scene): number => MURMURS[name].level(around(scene))
const perMinute = (name: HappeningName, scene?: Scene): number => HAPPENINGS[name].perMinute(around(scene))
const CLIMATES = SEASONS.flatMap((season) => weathersOf(season).map((weather) => ({ season, weather })))

/** Heard as soft as this, a sound is lost in everything else. */
const UNHEARD = 0.002

describe('the land around the ears', () => {
  const at = (place: PlaceName, fromWater = 3) => { const x = middleOf(place); return landAt(x, zAt(x, halfWidth(x) + fromWater)) }

  it('knows where trees, grass, rock walls and still water are', () => {
    expect(at('floodplain').trees).toBeGreaterThan(0.9)
    expect(at('meadow').trees).toBeLessThan(0.2)
    expect(at('meadow').grass).toBeGreaterThan(0.9)
    expect(at('floodplain').grass).toBe(0)
    expect(at('gorge', 1).walls).toBeGreaterThan(0.8)
    expect(at('gorge', 30).walls).toBeLessThan(0.1)
    expect(at('floodplain').walls).toBe(0)
    for (const place of ['beaverPond', 'pond', 'lake'] as const) expect(at(place, 2).stillWater).toBeLessThan(3)
    expect(at('gorge').stillWater).toBeGreaterThan(60)
  })

  it('hears the big fall best, and none far from all of them', () => {
    const besideFall = (x: number) => landAt(x, zAt(x, halfWidth(x) + 2)).falls
    const big = FALLS.reduce((most, one) => (one.drop > most.drop ? one : most))
    expect(besideFall(big.x)).toBeGreaterThan(besideFall(-52) * 1.8)
    expect(besideFall(-52)).toBeGreaterThan(0.2)
    expect(besideFall(80)).toBeLessThan(0.01)
  })

  it('knows on which side the water is', () => {
    const x = middleOf('pond')
    expect(landAt(x, zAt(x, 9)).waterSide).toBeCloseTo(-Math.PI / 2, 1)
    expect(landAt(x, zAt(x, -9)).waterSide).toBeCloseTo(Math.PI / 2, 1)
  })

  it('knows in which direction the nearest pond is, also when it lies far up or down the stream', () => {
    const [from, to] = extentOf('pond')
    const side = (x: number, distance: number): number => landAt(x, zAt(x, distance)).pondSide
    expect(side((from + to) / 2, 25)).toBeCloseTo(-Math.PI / 2, 1)
    expect(Math.abs(side(from - 30, 4))).toBeLessThan(0.3)
    expect(Math.abs(side(to + 30, -4))).toBeGreaterThan(Math.PI - 0.3)
    // The stream itself is beside them all the same.
    expect(landAt(from - 30, zAt(from - 30, 4)).waterSide).toBeCloseTo(-Math.PI / 2, 1)
  })
})

describe('what goes on all the time', () => {
  it('leaves rush in the wind while there are leaves, and bare twigs hiss when they are gone', () => {
    const windy = { wind: 0.8 }
    expect(level('leaves', { ...windy, season: 'summer' })).toBeGreaterThan(level('leaves', { ...windy, season: 'spring' }) * 1.5)
    expect(level('leaves', { ...windy, season: 'winter' })).toBeLessThan(UNHEARD)
    expect(level('twigs', { ...windy, season: 'winter' })).toBeGreaterThan(UNHEARD * 4)
    expect(level('twigs', { ...windy, season: 'summer' })).toBeLessThan(UNHEARD)
    for (const name of ['leaves', 'twigs', 'dryLeaves', 'grass'] as const) {
      const scene = { season: name === 'twigs' ? 'winter' : name === 'dryLeaves' ? 'autumn' : 'summer', place: name === 'grass' ? 'meadow' : 'floodplain' } as const
      expect(level(name, { ...scene, wind: 0.9 }), name).toBeGreaterThan(level(name, { ...scene, wind: 0.2 }) * 3)
      expect(level(name, { ...scene, wind: 0 }), name).toBeLessThan(UNHEARD)
    }
  })

  it('somebody who sits still hears more of a light wind above them, while a gust stays as loud as it is', () => {
    const OPEN = 1.6
    for (const [name, season] of [['leaves', 'summer'], ['twigs', 'winter'], ['dryLeaves', 'autumn'], ['wind', 'autumn']] as const) {
      const at = (gust: number, crowns: number): number => level(name, { season, gust, crowns })
      expect(at(0.15, OPEN), name).toBeGreaterThan(at(0.15, 1) * 1.4)
      expect(at(1, OPEN), name).toBeCloseTo(at(1, 1), 6)
      expect(at(1.4, OPEN), name).toBeCloseTo(at(1.4, 1), 6)
    }
  })

  it('leaves that dried on the tree rattle, green ones do not', () => {
    const windy = { wind: 0.7 }
    expect(level('dryLeaves', { ...windy, season: 'autumn' })).toBeGreaterThan(level('leaves', { ...windy, season: 'autumn' }))
    expect(level('dryLeaves', { ...windy, season: 'summer' })).toBeLessThan(UNHEARD)
  })

  it('grass is heard in the meadow, and not under snow', () => {
    expect(level('grass', { place: 'meadow', season: 'summer', wind: 0.6 })).toBeGreaterThan(UNHEARD * 2)
    expect(level('grass', { place: 'floodplain', season: 'summer', wind: 0.6 })).toBe(0)
    expect(level('grass', { place: 'meadow', season: 'winter', wind: 0.6 })).toBeLessThan(level('grass', { place: 'meadow', season: 'autumn', wind: 0.6 }) * 0.4)
  })

  it('rain sounds like what it falls on', () => {
    const rain = { weather: 'rain', intensity: 0.7 } as const
    expect(level('rainOnLeaves', { ...rain, season: 'summer' })).toBeGreaterThan(level('rainOnLeaves', { ...rain, season: 'lateAutumn' }) * 1.8)
    expect(level('rainOnGround', { ...rain, season: 'lateAutumn' })).toBeGreaterThan(level('rainOnGround', { ...rain, season: 'summer' }) * 1.5)
    expect(level('rainOnWater', { ...rain, place: 'pond', fromWater: 1 })).toBeGreaterThan(level('rainOnWater', { ...rain, fromWater: 25 }) * 4)
    expect(level('rainOnHood', rain)).toBeGreaterThan(UNHEARD * 4)
    expect(level('rainOnHood', { ...rain, sky: 0 })).toBe(0)
    expect(level('rainOnHood', { ...rain, onFoot: false })).toBe(0)
    expect(level('rain', { ...rain, sky: 0.2 })).toBeLessThan(level('rain', rain) * 0.7)
  })

  it('has no rain without rain', () => {
    for (const { season, weather } of CLIMATES) for (const name of ['rain', 'rainOnGround', 'rainOnHood', 'rainOnLeaves', 'rainOnWater'] as const) {
      if (weather === 'rain') expect(level('rain', { season, weather })).toBeGreaterThan(0)
      else expect(level(name, { season, weather }), `${name} ${season} ${weather}`).toBe(0)
    }
  })

  it('falls roar where they are, and frost takes some of it away', () => {
    const fall = { x: -298, fromWater: 2 }
    expect(level('falls', { ...fall })).toBeGreaterThan(UNHEARD * 8)
    expect(level('falls', { place: 'floodplain' })).toBeLessThan(UNHEARD)
    expect(level('falls', { ...fall, season: 'winter', weather: 'clear' })).toBeLessThan(level('falls', fall) * 0.8)
  })

  it('the air hums on a clear summer day and never in the cold', () => {
    expect(level('insects', { season: 'summer', weather: 'clear' })).toBeGreaterThan(UNHEARD)
    for (const { season, weather } of CLIMATES) if (season !== 'summer') expect(level('insects', { season, weather })).toBe(0)
  })

  it('stays quiet everywhere: beside a fall in heavy rain it is as loud as it gets', () => {
    for (const { season, weather } of CLIMATES) for (const { name: place } of PLACES) for (const intensity of [0.3, 1]) {
      const here = around({ season, weather, place, intensity, fromWater: 1 })
      const all = Object.values(MURMURS).reduce((sum, murmur) => sum + murmur.level(here) ** 2, 0) ** 0.5
      expect(all, `${season} ${weather} ${place}`).toBeLessThan(0.155)
      // And there is always something.
      expect(all).toBeGreaterThan(0.004)
    }
  })

  it('every sound is heard somewhere', () => {
    const heard = new Set<string>()
    for (const { season, weather } of CLIMATES) for (const { name: place } of PLACES) for (const name of Object.keys(MURMURS) as MurmurName[]) if (level(name, { season, weather, place, fromWater: 1, wind: 0.4 }) > UNHEARD) heard.add(name)
    expect(heard).toEqual(new Set(Object.keys(MURMURS)))
  })
})

describe('what happens now and then', () => {
  /** How often each was heard in a minute, when somebody listened for a long time. */
  const listen = (scene: Scene, minutes = 30, seed = 3) => {
    const [happenings, here] = [new Happenings(createRandom(seed)), around(scene)]
    const heard = new Map<string, number>()
    const TICK = 0.1
    for (let n = 0; n < (minutes * 60) / TICK; n++) for (const { name } of happenings.next(TICK, here)) heard.set(name, (heard.get(name) ?? 0) + 1)
    return (name: HappeningName): number => (heard.get(name) ?? 0) / minutes
  }
  const RARE: readonly HappeningName[] = ['bumblebee', 'creak', 'iceSong', 'nut', 'snowSlide', 'twig']

  it('rare sounds are rare, whatever the place, the season and the weather', () => {
    for (const { season, weather } of CLIMATES) for (const { name: place } of PLACES) for (const name of RARE) {
      expect(perMinute(name, { season, weather, place, fromWater: 1 }), `${name} ${season} ${weather} ${place}`).toBeLessThan(2.5)
    }
  })

  it('happens as often as its rule says', () => {
    const scene: Scene = { season: 'lateAutumn', weather: 'fog' }
    const often = listen(scene, 60)
    for (const name of ['drip', 'twig'] as const) {
      expect(often(name)).toBeGreaterThan(perMinute(name, scene) * 0.6)
      expect(often(name)).toBeLessThan(perMinute(name, scene) * 1.4)
    }
  })

  it('a twig cracks somewhere far away every few minutes, where there are trees', () => {
    expect(perMinute('twig')).toBeGreaterThan(1 / 6)
    expect(perMinute('twig')).toBeLessThan(1 / 1.5)
    expect(perMinute('twig', { place: 'meadow' })).toBeLessThan(perMinute('twig') / 4)
    expect(HAPPENINGS.twig.distance[0]).toBeGreaterThan(12)
  })

  it('drops fall from the trees in fog and after rain, and not in dry weather', () => {
    expect(perMinute('drip', { weather: 'fog' })).toBeGreaterThan(5)
    expect(perMinute('drip', { weather: 'clear' })).toBe(0)
    // The weather has cleared up, but the trees are still wet.
    expect(HAPPENINGS.drip.perMinute({ ...around({ weather: 'clear' }), wetTrees: 0.8 })).toBeGreaterThan(5)
    expect(perMinute('drip', { weather: 'fog', place: 'meadow' })).toBeLessThan(perMinute('drip', { weather: 'fog' }) / 4)
  })

  it('trunks creak only when the wind bends them', () => {
    expect(perMinute('creak', { gust: 0.2 })).toBe(0)
    expect(perMinute('creak', { gust: 0.9 })).toBeGreaterThan(0.8)
    expect(perMinute('creak', { gust: 0.9, place: 'meadow' })).toBeLessThan(0.3)
  })

  it('nuts fall in autumn, snow slides in winter, bumblebees fly in summer', () => {
    const only = (name: HappeningName, scene: Scene, seasons: readonly Season[], weather: Weather = 'overcast'): void => {
      for (const season of SEASONS) {
        const often = perMinute(name, { ...scene, season, weather })
        if (seasons.includes(season)) expect(often, `${name} ${season}`).toBeGreaterThan(0.2)
        else expect(often, `${name} ${season}`).toBeLessThan(0.05)
      }
    }
    only('nut', {}, ['autumn', 'lateAutumn'])
    only('leafLands', {}, ['autumn', 'lateAutumn'])
    only('snowSlide', {}, ['winter'])
    only('bumblebee', { place: 'meadow' }, ['summer'], 'clear')
  })

  it('the ice of ponds and lake sings in frost, and only near it', () => {
    const frost = { season: 'winter', weather: 'clear' } as const
    for (const place of ['beaverPond', 'pond', 'lake'] as const) expect(perMinute('iceSong', { ...frost, place }), place).toBeGreaterThan(0.25)
    expect(perMinute('iceSong', { ...frost, place: 'ravine' })).toBe(0)
    expect(perMinute('iceSong', { season: 'autumn', place: 'lake' })).toBe(0)
  })

  it('open water laps at the banks of pond and lake, and gurgles between the stones of the stream', () => {
    expect(perMinute('lap', { place: 'lake', fromWater: 1 })).toBeGreaterThan(6)
    expect(perMinute('lap', { place: 'gorge', fromWater: 1 })).toBe(0)
    // The first ice grows along the banks, although the middle is still open.
    for (const weather of ['clear', 'snow'] as const) expect(perMinute('lap', { place: 'lake', fromWater: 1, season: 'winter', weather })).toBeLessThan(1)
    expect(perMinute('gurgle', { place: 'gorge', fromWater: 0.5 })).toBeGreaterThan(4)
    expect(perMinute('gurgle', { place: 'gorge', fromWater: 20 })).toBeLessThan(0.5)
  })

  it('drops ring between rock walls', () => {
    expect(perMinute('wallDrip', { place: 'gorge', fromWater: 1 })).toBeGreaterThan(3)
    expect(perMinute('wallDrip', { place: 'floodplain' })).toBe(0)
  })

  it('is mostly quiet: never more than a sound every two seconds away from the water', () => {
    for (const { season, weather } of CLIMATES) for (const { name: place } of PLACES) {
      const here = around({ season, weather, place, fromWater: 12 })
      expect(Object.values(HAPPENINGS).reduce((sum, { perMinute: often }) => sum + often(here), 0), `${season} ${weather} ${place}`).toBeLessThan(30)
    }
  })

  it('every sound is heard somewhere', () => {
    for (const name of Object.keys(HAPPENINGS) as HappeningName[]) {
      const most = Math.max(...CLIMATES.flatMap(({ season, weather }) => PLACES.map(({ name: place }) => perMinute(name, { season, weather, place, fromWater: 1, wind: 0.6 }))))
      expect(most, name).toBeGreaterThan(0.1)
    }
  })

  it('does not make up for time in which nobody listened', () => {
    const [happenings, here] = [new Happenings(createRandom(1)), around({ weather: 'fog' })]
    expect(happenings.next(600, here).length).toBeLessThanOrEqual(3)
  })

  it('comes from where it can be', () => {
    const [happenings, here] = [new Happenings(createRandom(5)), around({ place: 'lake', fromWater: 2 })]
    for (let n = 0; n < 6000; n++) for (const { name, distance, angle } of happenings.next(0.1, here)) {
      const [least, most] = HAPPENINGS[name].distance
      expect(distance).toBeGreaterThanOrEqual(least)
      expect(distance).toBeLessThanOrEqual(most)
      // The lake lies toward -z here.
      if (name === 'lap') expect(Math.sin(angle)).toBeLessThan(-0.3)
    }
  })
})

describe('wind', () => {
  const blow = (wind: number, seconds = 300) => {
    const gusts = new Gusts(createRandom(2))
    return Array.from({ length: seconds * 10 }, () => gusts.update(0.1, wind))
  }

  it('comes in gusts that swell and fade without a jump', () => {
    const gusts = blow(0.6)
    const [least, most] = [Math.min(...gusts.slice(100)), Math.max(...gusts)]
    expect(most).toBeGreaterThan(least * 1.6)
    for (const [n, gust] of gusts.entries()) if (n > 0) expect(Math.abs(gust - gusts[n - 1]!)).toBeLessThan(0.05)
  })

  it('is as strong as the weather says, and still without wind', () => {
    const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length
    expect(mean(blow(0.8))).toBeGreaterThan(mean(blow(0.2)) * 3)
    expect(Math.max(...blow(0))).toBe(0)
  })
})
