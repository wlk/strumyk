import { describe, expect, it } from 'vitest'
import { registerOf } from '../src/audio/score'
import { FLUTE, hertz, PLUCK_RATE, REED, roomSamples, STRINGS, stringSamples, tineSamples, vowelAt } from '../src/audio/timbres'
import { createRandom } from '../src/core/random'

const RATE = PLUCK_RATE
const loudest = (samples: Float32Array, from = 0, to = samples.length): number => {
  let most = 0
  for (let i = Math.max(0, from); i < to; i++) most = Math.max(most, Math.abs(samples[i]!))
  return most
}
/** How much of a pitch there is in a part of the samples, and at which angle its wave stands there. */
const waveAt = (samples: Float32Array, f: number, from: number, length: number) => {
  let [re, im] = [0, 0]
  for (let i = from; i < from + length; i++) {
    const [angle, window] = [(2 * Math.PI * f * i) / RATE, 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - from)) / length)]
    re += samples[i]! * window * Math.cos(angle)
    im -= samples[i]! * window * Math.sin(angle)
  }
  return { size: Math.hypot(re, im) / length, angle: Math.atan2(im, re) }
}
/** By how many cents the samples are off the pitch. */
const centsOff = (samples: Float32Array, f: number): number => {
  const [from, length, apart] = [RATE * 0.2, RATE * 0.1, RATE * 0.02]
  const [a, b] = [waveAt(samples, f, from, length), waveAt(samples, f, from + apart, length)]
  const turned = ((b.angle - a.angle + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
  return 1200 * Math.log2(1 + turned / (2 * Math.PI * (apart / RATE)) / f)
}
const notes = (voice: 'harp' | 'kalimba' | 'pluck'): readonly number[] => {
  const [lowest, highest] = registerOf(voice)
  return Array.from({ length: highest - lowest + 1 }, (_, n) => lowest + n)
}

describe('instruments made of samples', () => {
  const made = {
    harp: (midi: number) => stringSamples(hertz(midi), STRINGS.harp, createRandom(midi)),
    kalimba: (midi: number) => tineSamples(hertz(midi), createRandom(midi)),
    pluck: (midi: number) => stringSamples(hertz(midi), STRINGS.pluck, createRandom(midi)),
  }

  it.each(['harp', 'kalimba', 'pluck'] as const)('%s is in tune on every note that it plays', (voice) => {
    for (const midi of notes(voice)) expect(Math.abs(centsOff(made[voice](midi), hertz(midi))), `${midi}`).toBeLessThan(4)
  })

  it.each(['harp', 'kalimba', 'pluck'] as const)('%s begins and ends in silence and fades', (voice) => {
    for (const midi of notes(voice).filter((_, n) => n % 6 === 0)) {
      const samples = made[voice](midi)
      expect(Math.abs(samples[0]!)).toBeLessThan(0.02)
      expect(loudest(samples, samples.length - 60)).toBeLessThan(0.002)
      expect(loudest(samples)).toBeGreaterThan(0.5)
      expect(loudest(samples)).toBeLessThanOrEqual(1)
      expect(loudest(samples, RATE * 1.5, RATE * 1.6)).toBeLessThan(0.5 * loudest(samples, 0, RATE * 0.1))
      // None pushes the loudspeaker to one side.
      expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(0.004)
    }
  })

  it('needs little room: a note is smaller than a small picture', () => {
    for (const voice of ['harp', 'kalimba', 'pluck'] as const) expect(made[voice](60).byteLength).toBeLessThan(400_000)
  })

  it('a harp rings longer and is rounder than a plucked string', () => {
    const [harp, pluck] = [made.harp(57), made.pluck(57)]
    expect(harp.length).toBeGreaterThan(pluck.length)
    const high = (samples: Float32Array): number => [9, 10, 11, 12, 13].reduce((sum, n) => sum + waveAt(samples, hertz(57) * n, 0, RATE / 10).size, 0) / waveAt(samples, hertz(57), 0, RATE / 10).size
    expect(high(harp)).toBeLessThan(high(pluck) * 0.6)
  })
})

describe('instruments made of harmonics', () => {
  it('a reed has the odd ones, a flute hardly more than the first', () => {
    const [first, second, third] = REED
    expect(second!).toBeLessThan(third! / 4)
    expect(third!).toBeGreaterThan(first! / 4)
    expect(Math.max(...FLUTE.slice(1))).toBeLessThan(FLUTE[0]! / 2)
  })

  it('voices sing a dark vowel on every pitch, and nothing in them is sharp', () => {
    const [lowest, highest] = registerOf('voices')
    for (let midi = lowest; midi <= highest; midi++) {
      const f = hertz(midi)
      const harmonics = vowelAt(f)
      const share = (from: number, to: number): number => harmonics.reduce((sum, size, n) => ((n + 1) * f >= from && (n + 1) * f < to ? sum + size ** 2 : sum), 0) / harmonics.reduce((sum, size) => sum + size ** 2, 0)
      expect(share(0, 1100)).toBeGreaterThan(0.9)
      expect(share(3500, 1e5)).toBeLessThan(0.0005)
      expect(Math.max(...harmonics)).toBe(1)
    }
  })
})

describe('a room', () => {
  it('answers after a moment and dies away, high notes first', () => {
    const room = roomSamples(RATE, 3, createRandom(5))
    expect(room[0]).toBe(0)
    expect(loudest(room, room.length - 100)).toBeLessThan(0.0001)
    expect(loudest(room, 0, RATE)).toBeGreaterThan(loudest(room, 2 * RATE) * 8)
    const rough = (from: number): number => {
      let [steps, sum] = [0, 0]
      for (let i = from; i < from + RATE * 0.3; i++) { steps += (room[i]! - room[i - 1]!) ** 2; sum += room[i]! ** 2 }
      return steps / sum
    }
    expect(rough(2 * RATE)).toBeLessThan(rough(RATE * 0.1) * 0.6)
  })
})
