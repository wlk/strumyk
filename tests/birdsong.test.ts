import { describe, expect, it } from 'vitest'
import { rateOf, renderSong, songOf } from '../src/audio/birdsong'
import { VOICES, type Voice } from '../src/config/fauna'
import { createRandom } from '../src/core/random'

const render = (voice: Voice, seed = 1): Float32Array => renderSong(songOf(voice, createRandom(seed)), createRandom(seed + 100), rateOf(voice))
/** Energy at one pitch in a part of a sound (Goertzel). */
const energyAt = (samples: Float32Array, rate: number, hertz: number, from: number, to: number): number => {
  const k = 2 * Math.cos((2 * Math.PI * hertz) / rate)
  let [a, b] = [0, 0]
  for (let i = Math.floor(from * rate); i < Math.min(samples.length, to * rate); i++) [a, b] = [samples[i]! + k * a - b, a]
  return a * a + b * b - k * a * b
}
const strongest = (voice: Voice, seed: number, pitches: readonly number[], to = Infinity): number =>
  pitches.filter((hertz) => hertz < rateOf(voice) / 2).map((hertz) => [hertz, energyAt(render(voice, seed), rateOf(voice), hertz, 0, to)] as const).toSorted((a, b) => b[1] - a[1])[0]![0]
const ladder = (from: number, to: number, step: number): readonly number[] => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, n) => from + n * step)

describe('songs', () => {
  it.each(VOICES)('%s: a clean sound that begins and ends in silence', (voice) => {
    for (const seed of [1, 2, 3]) {
      const samples = render(voice, seed)
      const seconds = samples.length / rateOf(voice)
      expect(seconds).toBeGreaterThan(0.25)
      expect(seconds).toBeLessThan(13)
      expect(samples.every(Number.isFinite)).toBe(true)
      const peak = samples.reduce((most, v) => Math.max(most, Math.abs(v)), 0)
      expect(peak).toBeCloseTo(1, 3)
      expect(Math.abs(samples[0]!)).toBeLessThan(0.02)
      expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.02)
    }
  })

  it.each(VOICES)('%s: never sings exactly the same twice', (voice) => {
    expect(songOf(voice, createRandom(1))).not.toEqual(songOf(voice, createRandom(2)))
    expect(songOf(voice, createRandom(1))).toEqual(songOf(voice, createRandom(1)))
  })

  it('lets the cuckoo call a third downwards', () => {
    const { notes } = songOf('cuckoo', createRandom(4))
    const [high, low] = [notes[0]!, notes[1]!]
    const interval = high.pitch[0]! / low.pitch[0]!
    expect(interval).toBeGreaterThan(1.15)
    expect(interval).toBeLessThan(1.35)
    const heard = strongest('cuckoo', 4, ladder(300, 1500, 10), high.seconds)
    expect(heard).toBeGreaterThan(500)
    expect(heard).toBeLessThan(800)
  })

  it('puts every voice where it belongs', () => {
    const range = (voice: Voice): number => strongest(voice, 1, ladder(80, 9000, 40))
    expect(range('greatTit')).toBeGreaterThan(2800)
    expect(range('chiffchaff')).toBeGreaterThan(2800)
    expect(range('blackbird')).toBeGreaterThan(1300)
    expect(range('blackbird')).toBeLessThan(3600)
    expect(range('woodPigeon')).toBeLessThan(700)
    expect(range('boar')).toBeLessThan(700)
    expect(range('grasshopper')).toBeGreaterThan(5000)
  })

  it('lets moor frogs bubble low and soft, and green frogs croak higher', () => {
    for (const seed of [1, 2, 3, 4]) {
      const [moor, green] = [strongest('moorFrog', seed, ladder(80, 5000, 20)), strongest('waterFrog', seed, ladder(80, 5000, 20))]
      expect(moor).toBeGreaterThan(250)
      expect(moor).toBeLessThan(560)
      expect(green).toBeGreaterThan(700)
      expect(green).toBeLessThan(2600)
      const [bubbles, croaks] = [songOf('moorFrog', createRandom(seed)).notes, songOf('waterFrog', createRandom(seed)).notes]
      expect(bubbles.length).toBeGreaterThan(5)
      expect(bubbles.at(-1)!.at).toBeLessThan(4)
      expect(croaks.length).toBeGreaterThan(4)
      expect(croaks.at(-1)!.at).toBeLessThan(2)
    }
  })

  it('lets the chaffinch fall in pitch', () => {
    const { notes } = songOf('chaffinch', createRandom(3))
    expect(notes[0]!.pitch[0]!).toBeGreaterThan(notes[Math.floor(notes.length * 0.7)]!.pitch[0]! * 1.15)
  })

  it('lets the woodpecker drum a dozen times in less than a second', () => {
    const { notes } = songOf('drumming', createRandom(3))
    expect(notes.length).toBeGreaterThan(9)
    expect(notes.at(-1)!.at).toBeLessThan(1)
  })

  it('is made quickly enough not to be noticed', () => {
    const start = performance.now()
    for (const voice of VOICES) render(voice)
    expect((performance.now() - start) / VOICES.length).toBeLessThan(40)
  })
})
