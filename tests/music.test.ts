import { describe, expect, it } from 'vitest'
import { Composer } from '../src/audio/composer'
import { pieceFor } from '../src/audio/pieces'
import { regionAt, REGIONS, type Region } from '../src/audio/regions'
import { registerOf, VOICES, type Note, type Piece } from '../src/audio/score'
import { SEASONS, weathersOf, type Season, type Weather } from '../src/config/settings'
import { createRandom } from '../src/core/random'
import { PLACES } from '../src/world/places'
import { zAt } from '../src/world/stream'

interface Climate { readonly season: Season; readonly weather: Weather }
const CLIMATES: readonly Climate[] = SEASONS.flatMap((season) => weathersOf(season).map((weather) => ({ season, weather })))

/** So many bars of a piece, each with the time at which it begins. */
const play = (piece: Piece, count = 24, seed = 4) => {
  const composer = new Composer(piece, createRandom(seed))
  let time = 0
  return Array.from({ length: count }, () => {
    const { seconds, notes } = composer.next()
    const bar = { at: time, seconds, notes }
    time += seconds
    return bar
  })
}
type Bars = ReturnType<typeof play>
const notesOf = (bars: Bars): readonly Note[] => bars.flatMap(({ notes }) => notes)
const lengthOf = (bars: Bars): number => bars.at(-1)!.at + bars.at(-1)!.seconds
const isMelody = ({ voice }: Note, { pad }: Piece): boolean => voice !== pad && voice !== 'drone'
/** Notes a minute that are neither chords nor drone. */
const pace = (piece: Piece): number => {
  const bars = play(piece, 60)
  return (60 * notesOf(bars).filter((note) => isMelody(note, piece)).length) / lengthOf(bars)
}
/** The twelve notes of an octave that a piece uses. */
const pitches = ({ root, scale }: Piece): ReadonlySet<number> => new Set(scale.map((step) => (root + step) % 12))
const shared = (a: Piece, b: Piece): number => [...pitches(a)].filter((note) => pitches(b).has(note)).length

describe('music', () => {
  it.each(SEASONS)('%s: every note is in the scale of its piece, inside its bar and at a sane level', (season) => {
    for (const weather of weathersOf(season)) for (const region of REGIONS) {
      const piece = pieceFor(season, weather, region)
      const bars = play(piece, 20)
      expect(notesOf(bars).length).toBeGreaterThan(24)
      for (const { seconds, notes } of bars) for (const note of notes) {
        expect(piece.scale).toContain((((note.midi - piece.root) % 12) + 12) % 12)
        expect(note.start).toBeGreaterThanOrEqual(0)
        expect(note.start).toBeLessThan(seconds)
        expect(note.velocity).toBeGreaterThan(0)
        expect(note.velocity).toBeLessThanOrEqual(1)
        expect(note.duration).toBeGreaterThan(0.2)
        expect(note.duration).toBeLessThan(40)
      }
    }
  })

  it('gives every instrument notes that it can play, and none that are shrill', () => {
    const heard = new Set<string>()
    for (const { season, weather } of CLIMATES) for (const region of REGIONS) for (const { voice, midi } of notesOf(play(pieceFor(season, weather, region)))) {
      const [lowest, highest] = registerOf(voice)
      expect(midi, voice).toBeGreaterThanOrEqual(lowest)
      expect(midi, voice).toBeLessThanOrEqual(highest)
      heard.add(voice)
    }
    // And none waits for its turn for ever.
    expect(heard).toEqual(new Set(VOICES))
  })

  it('is played by others in every kind of land, whatever the season and the weather', () => {
    for (const { season, weather } of CLIMATES) {
      const bands = REGIONS.map((region) => { const { pad, lead } = pieceFor(season, weather, region); return `${pad} ${lead}` })
      expect(new Set(bands).size, `${season} ${weather}`).toBe(REGIONS.length)
    }
  })

  it('lets one hear within a few bars that the land has changed', () => {
    for (const { season, weather } of CLIMATES) {
      const heard = REGIONS.map((region) => [...new Set(notesOf(play(pieceFor(season, weather, region), 7)).map(({ voice }) => voice))].sort().join(' '))
      expect(new Set(heard).size, `${season} ${weather}: ${heard.join(' | ')}`).toBe(REGIONS.length)
    }
  })

  it('stays in keys that fit together from one place to the next', () => {
    const beside = (n: number): Region => { const x = n === 0 ? -470 : PLACES[n]!.from + 1; return regionAt(x, zAt(x, -3)) }
    const regions = PLACES.map((_, n) => beside(n))
    // The ruins stand in the forest.
    const borders = [...regions.slice(1).map((region, n) => [regions[n]!, region] as const), ['forest', 'ruins'] as const]
    for (const { season, weather } of CLIMATES) for (const [a, b] of borders) {
      expect(shared(pieceFor(season, weather, a), pieceFor(season, weather, b)), `${season}: ${a} and ${b}`).toBeGreaterThanOrEqual(6)
    }
  })

  it('is another one in every season, also under the same mist', () => {
    const pieces = SEASONS.map((season) => pieceFor(season, 'fog', 'forest'))
    expect(new Set(pieces.map(({ root, scale }) => `${root % 12} ${scale.join()}`)).size).toBe(SEASONS.length)
    expect(new Set(pieces.map(({ rows }) => JSON.stringify(rows))).size).toBe(SEASONS.length)
    expect(new Set(pieces.map(({ barSeconds }) => barSeconds)).size).toBe(SEASONS.length)
  })

  it('is slow and sparse in the cold half of the year next to spring', () => {
    const spring = pace(pieceFor('spring', 'clear', 'forest'))
    for (const [season, weather] of [['lateAutumn', 'fog'], ['autumn', 'overcast'], ['winter', 'clear']] as const) expect(pace(pieceFor(season, weather, 'forest'))).toBeLessThan(spring * 0.7)
  })

  it('never hurries: hardly more than a note a second anywhere', () => {
    for (const { season, weather } of CLIMATES) for (const region of REGIONS) expect(pace(pieceFor(season, weather, region)), `${season} ${weather} ${region}`).toBeLessThan(75)
  })

  it('goes slower in mist, and drips in the rain', () => {
    for (const season of ['spring', 'summer', 'autumn', 'lateAutumn'] as const) {
      const [clear, fog, rain] = (['clear', 'fog', 'rain'] as const).map((weather) => pieceFor(season, weather, 'forest'))
      expect(fog!.barSeconds).toBeGreaterThan(clear!.barSeconds * 1.1)
      expect(fog!.brightness).toBeLessThan(clear!.brightness)
      expect(pace(fog!)).toBeLessThan(pace(clear!))
      expect(pace(rain!)).toBeGreaterThan(pace(fog!) * 1.5)
    }
  })

  it('breathes now and then, but never so long that one thinks it has stopped', () => {
    for (const { season, weather } of CLIMATES) for (const region of REGIONS) {
      const bars = play(pieceFor(season, weather, region), 80, 11)
      const notes = bars.flatMap(({ at, notes: inBar }) => inBar.map(({ start, duration }) => ({ from: at + start, to: at + start + duration }))).sort((a, b) => a.from - b.from)
      let [until, longest, rests] = [0, 0, 0]
      for (const { from, to } of notes) {
        longest = Math.max(longest, from - until)
        if (from - until > 4) rests++
        until = Math.max(until, to)
      }
      expect(longest, `${season} ${weather} ${region}`).toBeLessThan(28)
      expect(rests, `${season} ${weather} ${region}`).toBeGreaterThan(1)
      // Most of the time there is music.
      expect(rests).toBeLessThan(lengthOf(bars) / 45)
    }
  })

  it('begins with a chord and not with a tune, so that a new piece comes in softly', () => {
    for (const { season, weather } of CLIMATES) for (const region of REGIONS) {
      const piece = pieceFor(season, weather, region)
      const [first] = play(piece, 1)
      expect(first!.notes.length).toBeGreaterThan(1)
      expect(first!.notes.filter((note) => isMelody(note, piece))).toEqual([])
    }
  })

  it('has tunes: a few notes come back, although no two bars are the same', () => {
    for (const region of REGIONS) {
      const piece = pieceFor('autumn', 'overcast', region)
      const bars = play(piece, 60)
      expect(new Set(bars.map(({ notes }) => JSON.stringify(notes))).size).toBeGreaterThan(40)
      // The way from note to note, in steps of the scale: the same few ways are heard again and again.
      const ways = bars.map(({ notes }) => notes.filter(({ voice }) => voice === piece.lead).map(({ midi }) => midi)).filter((tune) => tune.length >= 2)
        .map((tune) => tune.slice(1).map((midi, n) => Math.sign(midi - tune[n]!)).join())
      expect(new Set(ways).size).toBeLessThan(ways.length * 0.6)
    }
  })
})
