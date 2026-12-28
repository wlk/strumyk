import { describe, expect, it } from 'vitest'
import { SEASONS, weathersOf, type Season, type Weather } from '../src/config/settings'
import { nextSpell, type Spell } from '../src/config/spells'
import { createRandom } from '../src/core/random'

const HOURS = 200
const FALLS: readonly Weather[] = ['rain', 'snow']

/** So many hours of weather that follows a misty morning. */
const weatherOf = (season: Season, usual = 0.5): readonly Spell[] => {
  const random = createRandom(11)
  const spells: Spell[] = [{ weather: 'fog', intensity: usual, seconds: 0 }]
  for (let time = 0; time < HOURS * 3600; time += spells.at(-1)!.seconds) spells.push(nextSpell(random, { season, weather: spells.at(-1)!.weather }, usual))
  return spells.slice(1)
}
const shareOf = (spells: readonly Spell[], weather: Weather): number => {
  const seconds = (some: readonly Spell[]) => some.reduce((sum, spell) => sum + spell.seconds, 0)
  return seconds(spells.filter((spell) => spell.weather === weather)) / seconds(spells)
}

describe('weather that changes by itself', () => {
  it.each(SEASONS)('brings in %s only what fits the season, and all of it', (season) => {
    expect(new Set(weatherOf(season).map(({ weather }) => weather))).toEqual(new Set(weathersOf(season)))
  })

  it.each(SEASONS)('in %s clouds gather before rain or snow falls, and nothing follows itself', (season) => {
    const spells = weatherOf(season)
    spells.slice(1).forEach(({ weather }, n) => {
      expect(weather).not.toBe(spells[n]!.weather)
      if (FALLS.includes(weather)) expect(spells[n]!.weather).toBe('overcast')
    })
  })

  it.each(SEASONS)('in %s it rains or snows a few times an hour, but most of the time it does not', (season) => {
    const spells = weatherOf(season)
    const showers = spells.filter(({ weather }) => FALLS.includes(weather))
    expect(showers.length / HOURS).toBeGreaterThan(1.5)
    expect(shareOf(spells, 'rain') + shareOf(spells, 'snow')).toBeLessThan(0.4)
  })

  it('late autumn stays misty, as in the photos, and summer sunny', () => {
    const [late, summer] = [weatherOf('lateAutumn'), weatherOf('summer')]
    for (const weather of ['clear', 'overcast', 'rain', 'snow'] as const) expect(shareOf(late, 'fog')).toBeGreaterThan(shareOf(late, weather) * 1.5)
    for (const weather of ['fog', 'overcast', 'rain'] as const) expect(shareOf(summer, 'clear')).toBeGreaterThan(shareOf(summer, weather) * 1.5)
  })

  it('is never in a hurry', () => {
    for (const season of SEASONS) for (const { seconds } of weatherOf(season)) expect(seconds).toBeGreaterThanOrEqual(90)
  })

  it('is as strong as the player likes it, a little more or less', () => {
    const mean = (spells: readonly Spell[]) => spells.reduce((sum, { intensity }) => sum + intensity, 0) / spells.length
    const [light, heavy] = [weatherOf('autumn', 0.1), weatherOf('autumn', 0.9)]
    expect(mean(heavy) - mean(light)).toBeGreaterThan(0.5)
    for (const { intensity } of [...light, ...heavy]) {
      expect(intensity).toBeGreaterThanOrEqual(0)
      expect(intensity).toBeLessThanOrEqual(1)
    }
  })
})
