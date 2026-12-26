import { describe, expect, it } from 'vitest'
import { chooseMood, composeBar, MOODS, type MoodName } from '../src/audio/score'
import { SEASONS, WEATHERS } from '../src/config/settings'
import { createRandom } from '../src/core/random'

const names = Object.keys(MOODS) as MoodName[]
const bars = (name: MoodName, count = 24) => {
  const random = createRandom(4)
  return Array.from({ length: count }, (_, bar) => composeBar(MOODS[name], bar, random))
}

describe('music', () => {
  it('has a mood for every season and weather', () => {
    for (const season of SEASONS) for (const weather of WEATHERS) expect(names).toContain(chooseMood(season, weather))
  })

  it('gives mist, autumn and winter their own atmospheric moods', () => {
    expect(chooseMood('lateAutumn', 'fog')).toBe('mist')
    expect(chooseMood('autumn', 'overcast')).toBe('autumn')
    expect(chooseMood('winter', 'clear')).toBe('winter')
    expect(chooseMood('winter', 'fog')).toBe('winter')
    expect(chooseMood('summer', 'fog')).toBe('mist')
    expect(chooseMood('spring', 'rain')).toBe('rain')
    expect(chooseMood('summer', 'clear')).toBe('summer')
    expect(chooseMood('spring', 'clear')).toBe('spring')
  })

  it.each(names)('%s: every note is in the scale, inside its bar and at a sane level', (name) => {
    const mood = MOODS[name]
    const notes = bars(name).flat()
    expect(notes.length).toBeGreaterThan(24)
    for (const note of notes) {
      expect(mood.scale).toContain((((note.midi - mood.root) % 12) + 12) % 12)
      expect(note.start).toBeGreaterThanOrEqual(0)
      expect(note.start).toBeLessThan(mood.barSeconds)
      expect(note.velocity).toBeGreaterThan(0)
      expect(note.velocity).toBeLessThanOrEqual(1)
      expect(note.midi).toBeGreaterThan(24)
      expect(note.midi).toBeLessThan(100)
    }
  })

  it('atmospheric moods are slow and sparse next to spring', () => {
    const pace = (name: MoodName) => bars(name).flat().filter((n) => n.voice !== 'pad' && n.voice !== 'drone').length / (24 * MOODS[name].barSeconds)
    for (const name of ['mist', 'winter', 'autumn'] as const) expect(pace(name)).toBeLessThan(pace('spring') * 0.7)
  })

  it('does not repeat the same bar over and over', () => {
    for (const name of names) expect(new Set(bars(name).map((bar) => JSON.stringify(bar))).size).toBeGreaterThan(16)
  })
})
