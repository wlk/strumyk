import { describe, expect, it } from 'vitest'
import { targetEnvironment, type EnvironmentState } from '../src/config/environment'
import { DEFAULT_SETTINGS, SEASONS, weathersOf, type Season, type Weather } from '../src/config/settings'
import { STEP } from '../src/physics/physicsWorld'
import { clothingFor, hasHood, type Clothing } from '../src/player/clothing'
import { Dressing, type Dressed } from '../src/player/dressing'
import { CHILLY, lookOf, type Look } from '../src/player/look'

const outside = (season: Season, weather: Weather, intensity = 0.5): EnvironmentState => targetEnvironment({ ...DEFAULT_SETTINGS, season, weather, intensity })
const wornIn = (season: Season, weather: Weather, chilly = 0): Clothing => clothingFor(outside(season, weather), chilly)
const EVERYBODY = [-CHILLY, 0, CHILLY] as const
/** The seasons that can have this weather. */
const seasonsWith = (weather: Weather): readonly Season[] => SEASONS.filter((season) => weathersOf(season).includes(weather))

describe('the air', () => {
  it('is warm in summer, cold in winter, and below freezing wherever snow falls', () => {
    const degrees = (season: Season, weather: Weather): number => outside(season, weather).temperature
    expect(degrees('summer', 'clear')).toBeGreaterThan(22)
    expect(degrees('winter', 'overcast')).toBeLessThan(0)
    for (const season of seasonsWith('snow')) expect(degrees(season, 'snow'), season).toBeLessThan(0)
    for (const season of seasonsWith('rain')) {
      expect(degrees(season, 'rain'), season).toBeGreaterThan(0)
      expect(degrees(season, 'rain'), season).toBeLessThan(degrees(season, 'overcast'))
    }
  })
})

describe('what walkers wear', () => {
  it('is what the photos show in late autumn: waxed jacket, wool hat, scarf and gloves', () => {
    for (const chilly of EVERYBODY) for (const weather of ['fog', 'overcast', 'rain'] as const) expect(wornIn('lateAutumn', weather, chilly), weather).toEqual({ top: 'jacket', hat: 'wool', hands: 'gloves', scarf: true, trousers: 'heavy' })
  })

  it('is a shirt with short sleeves on a dry day in summer, with a cap against the sun and nothing on the hands', () => {
    for (const chilly of EVERYBODY) for (const weather of ['clear', 'overcast', 'fog'] as const) expect(wornIn('summer', weather, chilly), weather).toEqual({ top: 'shirt', hat: 'cap', hands: 'bare', scarf: false, trousers: 'light' })
  })

  it('is a thin raincoat in the warm rain of summer', () => {
    for (const chilly of EVERYBODY) expect(wornIn('summer', 'rain', chilly)).toMatchObject({ top: 'raincoat', hat: 'cap', hands: 'bare', scarf: false })
  })

  it('is a down jacket with everything that keeps warm in frost and snow', () => {
    for (const chilly of EVERYBODY) {
      for (const weather of weathersOf('winter')) expect(wornIn('winter', weather, chilly), weather).toMatchObject({ top: 'down', hat: 'wool', hands: 'gloves', scarf: true })
      for (const season of seasonsWith('snow')) expect(wornIn(season, 'snow', chilly), season).toMatchObject({ top: 'down', hat: 'wool', hands: 'gloves', scarf: true })
    }
  })

  it('is a jacket without scarf and gloves on a mild day in spring', () => {
    expect(wornIn('spring', 'clear')).toMatchObject({ top: 'jacket', hat: 'cap', hands: 'bare', scarf: false })
  })

  it('never leaves anybody in the rain or in the snow without a hood', () => {
    for (const weather of ['rain', 'snow'] as const) for (const season of seasonsWith(weather)) for (const chilly of EVERYBODY) expect(hasHood(wornIn(season, weather, chilly)), `${season} ${weather}`).toBe(true)
  })

  it('gets warmer piece by piece: nobody wears a scarf with bare hands, or a shirt with a wool hat', () => {
    for (let temperature = -15; temperature <= 32; temperature += 0.25) for (const rainRate of [0, 0.6]) {
      const { top, hat, hands, scarf } = clothingFor({ temperature, rainRate, snowRate: 0 }, 0)
      if (scarf) expect([hat, hands], `${temperature}`).toEqual(['wool', 'gloves'])
      if (top === 'shirt' || top === 'raincoat') expect([hat, hands, scarf], `${temperature}`).toEqual(['cap', 'bare', false])
      if (top === 'down') expect(scarf, `${temperature}`).toBe(true)
    }
  })

  it('differs a little between people: some feel the cold sooner', () => {
    const between = Array.from({ length: 40 }, (_, n) => n - 10).filter((temperature) => {
      const [hardy, chilly] = [-CHILLY, CHILLY].map((some) => clothingFor({ temperature, rainRate: 0, snowRate: 0 }, some))
      return JSON.stringify(hardy) !== JSON.stringify(chilly)
    })
    expect(between.length).toBeGreaterThan(3)
  })
})

describe('changing clothes', () => {
  const HEAD = { x: 0, y: 2, z: 0 }
  const someone = (hood: boolean): Look => ({ ...lookOf(''), hood })
  const dress = (dressing: Dressing, environment: EnvironmentState, seconds: number, look = someone(false)): readonly Dressed[] =>
    Array.from({ length: Math.round(seconds / STEP) }, () => dressing.update(environment, HEAD, look, STEP))
  /** Longer than anybody takes. */
  const LONG = 60

  it('is done already by somebody who was not seen before', () => {
    expect(new Dressing(3).update(outside('summer', 'clear'), HEAD, someone(false), STEP)).toEqual({ clothing: wornIn('summer', 'clear'), hood: 0 })
    expect(new Dressing(3).update(outside('summer', 'rain'), HEAD, someone(false), STEP)).toEqual({ clothing: wornIn('summer', 'rain'), hood: 1 })
  })

  it('takes a moment, not the same for everybody', () => {
    const changes = [1, 2, 3, 4].map((seed) => {
      const dressing = new Dressing(seed)
      dress(dressing, outside('summer', 'clear'), 1)
      return dress(dressing, outside('winter', 'clear'), 15).findIndex(({ clothing: { top } }) => top === 'down') * STEP
    })
    for (const after of changes) { expect(after).toBeGreaterThan(0.3); expect(after).toBeLessThan(8) }
    expect(Math.max(...changes) - Math.min(...changes)).toBeGreaterThan(0.5)
  })

  it('happens once, not for every degree on the way from winter to summer', () => {
    const dressing = new Dressing(2)
    const [from, to] = [outside('winter', 'clear'), outside('summer', 'clear')]
    dress(dressing, from, 1)
    const tops = Array.from({ length: 20 / STEP }, (_, n) => {
      const temperature = to.temperature + (from.temperature - to.temperature) * Math.exp(-0.9 * n * STEP)
      return dressing.update({ ...to, temperature }, HEAD, someone(false), STEP).clothing.top
    })
    expect(tops.filter((top, n) => n > 0 && top !== tops[n - 1])).toEqual(['shirt'])
  })

  it('puts the coat on before its hood goes up, and takes the hood down before the coat comes off', () => {
    for (const likesHood of [false, true]) {
      const [dressing, look] = [new Dressing(4), someone(likesHood)]
      dress(dressing, outside('summer', 'clear'), 1, look)
      const shower = dress(dressing, outside('summer', 'rain', 1), LONG, look)
      const after = dress(dressing, outside('summer', 'clear'), LONG, look)
      for (const { clothing, hood } of [...shower, ...after]) if (!hasHood(clothing)) expect(hood).toBe(0)
      expect(shower.at(-1)).toEqual({ clothing: wornIn('summer', 'rain'), hood: 1 })
      expect(after.at(-1)).toEqual({ clothing: wornIn('summer', 'clear'), hood: 0 })
    }
  })

  it('takes the hood down under a roof that somebody built, and puts it up again outside, in the same coat', () => {
    const [dressing, rain] = [new Dressing(2), outside('summer', 'rain', 1)]
    const stand = (isBelowRoof: boolean): Dressed =>
      Array.from({ length: LONG / STEP }, () => dressing.update(rain, HEAD, someone(false), STEP, () => isBelowRoof)).at(-1)!
    expect(stand(false)).toEqual({ clothing: wornIn('summer', 'rain'), hood: 1 })
    expect(stand(true)).toEqual({ clothing: wornIn('summer', 'rain'), hood: 0 })
    expect(stand(false)).toEqual({ clothing: wornIn('summer', 'rain'), hood: 1 })
  })

  it('leaves the hood up on those who like it, as long as they wear a jacket', () => {
    const look = someone(true)
    expect(dress(new Dressing(1), outside('lateAutumn', 'fog'), 20, look).every(({ hood }) => hood === 1)).toBe(true)
  })

  it('gives the same clothes again while nothing changes: nobody has to compare them piece by piece', () => {
    const dressing = new Dressing(1)
    const worn = dress(dressing, outside('spring', 'clear'), 3).map(({ clothing }) => clothing)
    expect(new Set(worn).size).toBe(1)
  })
})
