import { describe, expect, it } from 'vitest'
import { ANIMALS, choirIn, insectsIn, singerOf, visitsIn } from '../src/config/fauna'
import { SEASONS, weathersOf } from '../src/config/settings'

const minutes = (season: (typeof SEASONS)[number], kind: (typeof ANIMALS)[number], weather: 'clear' | 'fog' | 'rain' = 'clear') =>
  (visitsIn({ season, weather }).get(kind) ?? Infinity) / 60

describe('animals through the year', () => {
  it('somebody comes by every two minutes or so, not all the time', () => {
    for (const season of SEASONS) {
      const perMinute = [...visitsIn({ season, weather: 'clear' }).values()].reduce((sum, seconds) => sum + 60 / seconds, 0)
      expect(1 / perMinute, season).toBeGreaterThan(1.5)
      expect(1 / perMinute, season).toBeLessThan(3)
    }
  })

  it('a squirrel comes a few times an hour, a roe deer less often, wild boar hardly ever', () => {
    for (const season of SEASONS) {
      expect(minutes(season, 'squirrel')).toBeGreaterThanOrEqual(8)
      expect(minutes(season, 'squirrel')).toBeLessThanOrEqual(16)
      expect(minutes(season, 'roeDeer')).toBeGreaterThan(minutes(season, 'squirrel') * 1.4)
      expect(minutes(season, 'wildBoar')).toBeGreaterThan(minutes(season, 'roeDeer') * 3)
    }
  })

  it('every season has its own animals', () => {
    const about = SEASONS.map((season) => [...visitsIn({ season, weather: 'clear' }).keys()].join())
    expect(new Set(about).size).toBe(SEASONS.length)
    expect(minutes('winter', 'hedgehog')).toBe(Infinity)
    expect(minutes('winter', 'bullfinches')).toBeLessThan(minutes('lateAutumn', 'bullfinches'))
    expect(minutes('summer', 'bullfinches')).toBe(Infinity)
    expect(minutes('spring', 'cranes')).toBeLessThan(Infinity)
    expect(minutes('winter', 'cranes')).toBe(Infinity)
  })

  it('rain keeps them under cover, and nobody flies high in the mist', () => {
    expect(minutes('spring', 'roeDeer', 'rain')).toBeGreaterThan(minutes('spring', 'roeDeer'))
    expect(minutes('spring', 'cranes', 'fog')).toBe(Infinity)
  })
})

describe('insects', () => {
  it('fly from spring to autumn, most of them in summer', () => {
    const butterflies = (season: (typeof SEASONS)[number]) => {
      const { brimstone, orangeTip, peacock, admiral } = insectsIn({ season, weather: 'clear' })
      return brimstone + orangeTip + peacock + admiral
    }
    expect(butterflies('summer')).toBeGreaterThan(butterflies('autumn'))
    expect(butterflies('spring')).toBeGreaterThan(0)
    expect(insectsIn({ season: 'summer', weather: 'clear' }).demoiselle).toBeGreaterThan(0)
    for (const season of ['lateAutumn', 'winter'] as const) expect(Object.values(insectsIn({ season, weather: 'clear' })).every((n) => n === 0)).toBe(true)
  })

  it('stay on the ground in the rain', () => {
    expect(Object.values(insectsIn({ season: 'summer', weather: 'rain' })).every((n) => n === 0)).toBe(true)
  })
})

describe('bird song', () => {
  it('is loudest in spring and rare in winter and rain, but never missing', () => {
    const rates = SEASONS.map((season) => choirIn({ season, weather: 'clear' }).perMinute)
    expect(Math.max(...rates)).toBe(rates[0])
    expect(Math.min(...rates)).toBe(rates[4])
    for (const season of SEASONS) for (const weather of weathersOf(season)) expect(choirIn({ season, weather }).perMinute).toBeGreaterThan(0)
    expect(choirIn({ season: 'spring', weather: 'rain' }).perMinute).toBeLessThan(rates[0]! / 4)
  })

  it('has the cuckoo in spring and the bullfinch in winter', () => {
    const heard = (season: (typeof SEASONS)[number]) => new Set(Array.from({ length: 200 }, (_, n) => singerOf(choirIn({ season, weather: 'clear' }), n / 199)))
    expect(heard('spring')).toContain('cuckoo')
    expect(heard('winter')).not.toContain('cuckoo')
    expect(heard('winter')).toContain('bullfinch')
    expect(heard('summer')).toContain('oriole')
  })
})
