import { beforeAll, describe, expect, it } from 'vitest'
import { skyDistance, targetEnvironment, type EnvironmentState } from '../src/config/environment'
import { DEFAULT_SETTINGS, type Season, type Settings } from '../src/config/settings'
import { frogsIn } from '../src/config/frogs'
import { FlownForest } from '../src/game/flyover/flownForest'
import { planYear, YEAR } from '../src/game/flyover/year'
import { Simulation } from '../src/game/simulation'
import { Frogs } from '../src/game/systems/frogs'
import { Rainwater } from '../src/game/systems/rainwater'
import { Skies } from '../src/game/systems/skies'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { createLayout } from '../src/world/layout'
import { centerZ } from '../src/world/stream'

/** As long as the flight, seconds. */
const LASTS = 200
const RAINY: Settings = { ...DEFAULT_SETTINGS, season: 'autumn', weather: 'rain', intensity: 1, wind: 0.6, flow: 2 }
const momentAt = planYear(RAINY)
/** The middle of a season of the year. */
const middleOf = (season: Season): number => (YEAR.indexOf(season) + 0.5) / YEAR.length
const seconds = Array.from({ length: LASTS + 1 }, (_, n) => n / LASTS)
const CLEAR = targetEnvironment({ ...RAINY, season: 'summer', weather: 'clear' })

describe('the year that passes during the flight', () => {
  it('has all five seasons in their order, and ends in the spring it began with', () => {
    const inTurn = seconds.map((share) => momentAt(share).season).filter((season, n, all) => season !== all[n - 1])
    expect(inTurn).toEqual(['spring', 'summer', 'autumn', 'lateAutumn', 'winter', 'spring'])
  })

  it('shows each season as it is, for a while', () => {
    expect(momentAt(middleOf('summer')).now.foliage).toBe(1)
    expect(momentAt(middleOf('winter')).now.snowCover).toBeGreaterThan(0.8)
    expect(momentAt(middleOf('lateAutumn')).now.fallenLeaves).toBe(1)
    for (const season of YEAR) {
      const still = seconds.filter((share) => momentAt(share).season === season && momentAt(share).now === momentAt(middleOf(season)).now)
      expect(still.length, season).toBeGreaterThan(10)
    }
  })

  it('has clear weather all the time, whatever the player chose', () => {
    for (const share of seconds) {
      const { now } = momentAt(share)
      expect([now.rainRate, now.snowRate]).toEqual([0, 0])
      expect(now.clouds).toBeCloseTo(CLEAR.clouds, 6)
      expect(now.sunIntensity).toBeCloseTo(CLEAR.sunIntensity, 6)
      expect(now.fogDensity).toBeLessThan(CLEAR.fogDensity)
      expect(now.wetness).toBeLessThan(0.2)
    }
  })

  it('turns from one season into the next without a jump', () => {
    // The colour of leaves counts as far as there are any.
    const seen = ({ foliage, foliageColorA: a, foliageColorB: b, ...rest }: EnvironmentState): object => ({ ...rest, foliage, a: a.map((v) => v * foliage), b: b.map((v) => v * foliage) })
    const numbersOf = (state: EnvironmentState): readonly number[] => Object.values(seen(state)).flat() as readonly number[]
    const all = seconds.map((share) => numbersOf(momentAt(share).now))
    // Within a second nothing gets more than a fifth of its whole way further.
    all.slice(1).forEach((now, n) => now.forEach((v, key) => {
      const range = Math.max(...all.map((row) => row[key]!)) - Math.min(...all.map((row) => row[key]!))
      expect(Math.abs(v - all[n]![key]!), `number ${key} after ${n} s`).toBeLessThanOrEqual(range * 0.2 + 1e-9)
    }))
  })

  it('has green leaves in spring as soon as there are any', () => {
    const budding = seconds.map((share) => momentAt(share).now).slice(Math.round(middleOf('winter') * LASTS)).find(({ foliage }) => foliage > 0.05)!
    expect(budding.foliageColorA[1]).toBeGreaterThan(budding.foliageColorA[0])
  })

  it('says ahead when the sky is about to change, and when it is still', () => {
    const [still, turning] = [momentAt(middleOf('winter')), momentAt(4 / YEAR.length)]
    expect(skyDistance(still.now, still.soon)).toBe(0)
    expect(skyDistance(turning.now, turning.soon)).toBeGreaterThan(0.002)
  })

  it('leaves the water and the warmth of the player as they are', () => {
    const own = targetEnvironment(RAINY)
    for (const share of seconds) {
      const { now } = momentAt(share)
      expect([now.inflow, now.temperature, now.wind].map((v) => v.toFixed(6))).toEqual([own.inflow, own.temperature, targetEnvironment({ ...RAINY, weather: 'clear' }).wind].map((v) => v.toFixed(6)))
    }
  })
})

describe('the forest while a camera flies over it', () => {
  let sim: Simulation
  const heard: Settings[] = []
  const X = 60
  const over = { x: X, y: 5, z: centerZ(X), yaw: 0 }
  const run = (time: number, each: () => void = () => undefined): void => { for (let t = 0; t < time; t += STEP) { each(); sim.step(IDLE, 0); sim.takeEvents() } }
  const snowOnTrees = (): number => Math.max(...sim.trees.between(X - 8, X + 8).map(({ id }) => sim.forest.load(id).snow))

  beforeAll(async () => {
    await loadRapier()
    sim = new Simulation(createLayout(), RAINY, { settleSeconds: 0.2, waterSeconds: 0.2 })
  }, 60_000)

  it('goes through the seasons with everything in it, and is the forest of the player again afterwards', () => {
    const forest = new FlownForest(sim, () => RAINY, (settings) => heard.push(settings))
    const before = { environment: sim.environment, wet: sim.forest.load(0).wet }
    expect(before.wet).toBeGreaterThan(0.9)
    forest.watch(over, 0)
    // At once: nobody sees how the rain stops.
    expect(sim.environment).toMatchObject({ rainRate: 0, foliage: targetEnvironment({ ...RAINY, season: 'spring' }).foliage })
    expect(sim.forest.load(0).wet).toBeLessThan(0.05)
    expect(snowOnTrees()).toBe(0)
    run(6, () => forest.watch(over, middleOf('winter')))
    expect(sim.environment.snowCover).toBeGreaterThan(0.8)
    // In clear weather no snow falls, but in winter it lies on the trees.
    expect(snowOnTrees()).toBeGreaterThan(0.6)
    forest.leave()
    expect(sim.environment).toEqual(before.environment)
    expect(sim.targetEnvironment).toEqual(before.environment)
    expect(sim.forest.load(0).wet).toBeCloseTo(before.wet, 1)
    expect(snowOnTrees()).toBeLessThan(0.01)
    run(0.2)
    expect(sim.environment.rainRate).toBeCloseTo(before.environment.rainRate, 6)
  })

  it('tells music and birds of each season once, and of the settings of the player in the end', () => {
    expect(heard.map(({ season, weather }) => `${season} ${weather}`)).toEqual(['spring clear', 'winter clear', 'autumn rain'])
    expect(heard.at(-1)).toBe(RAINY)
    // How loud it is stays the choice of the player.
    for (const { music, musicOn, volume } of heard) expect({ music, musicOn, volume }).toEqual({ music: RAINY.music, musicOn: RAINY.musicOn, volume: RAINY.volume })
  })

  it('hears of other settings during the flight only when it is over', () => {
    heard.length = 0
    let own = RAINY
    const forest = new FlownForest(sim, () => own, (settings) => heard.push(settings))
    forest.watch(over, middleOf('summer'))
    own = { ...RAINY, season: 'winter', weather: 'snow' }
    sim.configure(own)
    forest.remind()
    expect(sim.get(Frogs).life.life).toEqual(frogsIn({ ...own, season: 'summer', weather: 'clear' }))
    run(0.5, () => forest.watch(over, middleOf('summer')))
    expect(sim.environment.foliage).toBe(1)
    expect(new Set(heard.map(({ season, weather }) => `${season} ${weather}`))).toEqual(new Set(['summer clear']))
    forest.leave()
    expect(sim.targetEnvironment).toEqual(targetEnvironment(own))
    expect(heard.at(-1)).toBe(own)
    sim.configure(RAINY)
    sim.settleEnvironment()
  })

  it('keeps its clear sky when the weather of the player changes by itself, and shows it afterwards', () => {
    let own = RAINY
    const forest = new FlownForest(sim, () => own, () => undefined)
    sim.get(Skies).hurry()
    let changes = 0
    for (let t = 0; t < 4; t += STEP) {
      forest.watch(over, middleOf('spring'))
      sim.step(IDLE, 0)
      for (const event of sim.takeEvents()) if (event.type === 'weather') {
        changes++
        own = { ...own, weather: event.weather, intensity: event.intensity }
        sim.configure(own)
      }
      expect(sim.environment).toMatchObject({ rainRate: 0, snowRate: 0 })
    }
    expect(changes).toBe(1)
    forest.leave()
    expect(sim.targetEnvironment).toEqual(targetEnvironment(own))
    // It is still on its way, as if nobody had looked away.
    expect(sim.environment).not.toEqual(targetEnvironment(own))
    expect(sim.environment).not.toEqual(targetEnvironment(RAINY))
    sim.configure(RAINY)
    sim.settleEnvironment()
  })

  it('keeps the rain that has gathered on the ground for the walk, also for one that is saved meanwhile', () => {
    const rain = sim.get(Rainwater)
    run(0.1)
    rain.stands(0.09)
    const forest = new FlownForest(sim, () => RAINY, () => undefined)
    run(3, () => forest.watch(over, middleOf('summer')))
    expect(rain.gathered).toBeCloseTo(0.09, 2)
    // Clear summer days leave no puddles, and make no stream brown.
    expect(rain.runoff).toBe(0)
    forest.leave()
    run(0.1)
    expect(rain.gathered).toBeCloseTo(0.09, 2)
    expect(rain.runoff).toBeGreaterThan(0)
  })

  it('has frogs in its spring and none in its winter', () => {
    const frogs = sim.get(Frogs)
    const forest = new FlownForest(sim, () => RAINY, () => undefined)
    forest.watch(over, middleOf('spring'))
    expect(frogs.life.life).toEqual(frogsIn({ ...RAINY, season: 'spring', weather: 'clear' }))
    forest.watch(over, middleOf('winter'))
    expect(frogs.life.life).toBeNull()
    forest.leave()
    expect(frogs.life.life).toEqual(frogsIn(RAINY))
  })
})
