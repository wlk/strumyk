import { describe, expect, it } from 'vitest'
import { Concert, type Song } from '../src/audio/concert'
import { choirIn } from '../src/config/fauna'
import type { Season, Weather } from '../src/config/settings'
import { createRandom } from '../src/core/random'

const listen = (season: Season, weather: Weather, minutes: number, seed = 3): readonly (Song & { readonly time: number })[] => {
  const concert = new Concert(createRandom(seed))
  const songs: (Song & { readonly time: number })[] = []
  for (let time = 0; time < minutes * 60; time += 0.1) {
    const song = concert.next(time, choirIn({ season, weather }))
    if (song) songs.push({ ...song, time })
  }
  return songs
}

describe('concert', () => {
  it('is full in spring and nearly silent in winter', () => {
    const [spring, winter] = [listen('spring', 'clear', 20), listen('winter', 'clear', 20)]
    expect(spring.length / 20).toBeGreaterThan(9)
    expect(spring.length / 20).toBeLessThan(22)
    expect(winter.length / 20).toBeLessThan(3)
    expect(winter.length).toBeGreaterThan(5)
  })

  it('falls silent in the rain', () => {
    expect(listen('spring', 'rain', 20).length).toBeLessThan(listen('spring', 'clear', 20).length / 4)
  })

  it('has only singers of the season', () => {
    const voices = new Set(listen('winter', 'clear', 60).map(({ voice }) => voice))
    expect(voices).not.toContain('cuckoo')
    expect(voices).toContain('bullfinch')
  })

  it('lets a singer stay on its perch for a few songs', () => {
    const songs = listen('spring', 'clear', 10)
    const perches = new Map<number, number>()
    for (const { angle } of songs) perches.set(angle, (perches.get(angle) ?? 0) + 1)
    expect(perches.size).toBeLessThan(songs.length / 2)
    expect(perches.size).toBeGreaterThan(5)
  })

  it('stops when the season changes', () => {
    const concert = new Concert(createRandom(2))
    for (let time = 0; time < 120; time += 0.1) concert.next(time, choirIn({ season: 'spring', weather: 'clear' }))
    const later = new Set<string>()
    for (let time = 120; time < 1500; time += 0.1) {
      const song = concert.next(time, choirIn({ season: 'winter', weather: 'clear' }))
      if (song) later.add(song.voice)
    }
    expect(later).not.toContain('chaffinch')
  })
})
