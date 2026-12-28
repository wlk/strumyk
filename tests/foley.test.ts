import { describe, expect, it } from 'vitest'
import { FOLEY, FOLEY_RATE, type FoleyName, wallEcho } from '../src/audio/surroundings/foley'
import { LOOPS } from '../src/audio/surroundings/loops'
import { createRandom } from '../src/core/random'

const RATE = FOLEY_RATE
const loudest = (samples: Float32Array, from = 0, to = samples.length): number => {
  let most = 0
  for (let i = Math.max(0, Math.floor(from)); i < Math.min(samples.length, to); i++) most = Math.max(most, Math.abs(samples[i]!))
  return most
}
const size = (samples: Float32Array, from = 0, to = samples.length): number => {
  let sum = 0
  for (let i = Math.floor(from); i < Math.min(samples.length, to); i++) sum += samples[i]! ** 2
  return Math.sqrt(sum / (to - from))
}
/** Middle of the spectrum in a part of the samples, hertz: from how fast the wave moves compared to how large it is. */
const pitchOf = (samples: Float32Array, rate = RATE, from = 0, to = samples.length): number => {
  let [steps, sum] = [0, 0]
  for (let i = Math.floor(from) + 1; i < Math.min(samples.length, to); i++) { steps += (samples[i]! - samples[i - 1]!) ** 2; sum += samples[i]! ** 2 }
  return (Math.asin(Math.min(1, Math.sqrt(steps / sum) / 2)) * rate) / Math.PI
}
const NAMES = Object.keys(FOLEY) as FoleyName[]
const variants = (name: FoleyName): readonly Float32Array[] => [1, 2, 3, 4, 5, 6].map((seed) => FOLEY[name](createRandom(seed)))

describe('sounds that are made for the moment', () => {
  it.each(NAMES)('%s begins and ends in silence, so it never clicks, and fills its range', (name) => {
    for (const samples of variants(name)) {
      expect(Math.abs(samples[0]!)).toBeLessThan(0.001)
      expect(loudest(samples, samples.length - 20)).toBeLessThan(0.004)
      expect(loudest(samples)).toBeGreaterThan(0.6)
      expect(loudest(samples)).toBeLessThanOrEqual(1)
      expect(samples.every(Number.isFinite)).toBe(true)
      expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(0.02)
    }
  })

  it.each(NAMES)('%s is different every time, and not too long', (name) => {
    const [a, b] = variants(name)
    expect(a!.length === b!.length && a!.every((value, i) => value === b![i])).toBe(false)
    for (const samples of variants(name)) {
      expect(samples.length / RATE).toBeGreaterThan(0.05)
      expect(samples.length / RATE).toBeLessThan(name === 'bumblebee' ? 7 : 3)
    }
  })

  it('wood, water and snow are dull, a dry leaf is bright', () => {
    for (const name of ['creak', 'gurgle', 'lap', 'bumblebee'] as const) for (const samples of variants(name)) expect(pitchOf(samples), name).toBeLessThan(1300)
    for (const samples of variants('leafLands')) expect(pitchOf(samples)).toBeGreaterThan(2000)
  })

  it('ice sings from high to low', () => {
    for (const samples of variants('iceSong')) {
      const begins = samples.findIndex((value) => Math.abs(value) > 0.1)
      // The next crack comes a quarter of a second later at the earliest.
      expect(pitchOf(samples, RATE, begins, begins + RATE * 0.03)).toBeGreaterThan(pitchOf(samples, RATE, begins + RATE * 0.14, begins + RATE * 0.22) * 1.7)
    }
  })

  it('a twig breaks all at once', () => {
    for (const samples of variants('twig')) expect(size(samples, 0, RATE * 0.12)).toBeGreaterThan(size(samples, RATE * 0.2, RATE * 0.32) * 4)
  })

  it('a bumblebee comes and goes', () => {
    for (const samples of variants('bumblebee')) {
      const part = samples.length / 5
      expect(size(samples, 2 * part, 3 * part)).toBeGreaterThan(size(samples, 0, part) * 3)
      expect(size(samples, 2 * part, 3 * part)).toBeGreaterThan(size(samples, 4 * part, 5 * part) * 3)
      // It flies in from where nobody hears it, and is not switched on there.
      const loud = size(samples, 2 * part, 3 * part)
      expect(size(samples, RATE * 0.05, RATE * 0.15)).toBeLessThan(loud * 0.02)
      expect(size(samples, samples.length - RATE * 0.15, samples.length - RATE * 0.05)).toBeLessThan(loud * 0.02)
    }
  })
})

describe('sounds that repeat', () => {
  it.each(Object.entries(LOOPS))('%s has no seam', (_, { rate, make }) => {
    const samples = make(createRandom(7))
    expect(samples.length / rate).toBeGreaterThan(3.9)
    // As strong as all the others, so that the levels of the murmurs can be compared.
    expect(size(samples)).toBeCloseTo(0.577, 2)
    expect(loudest(samples)).toBeLessThan(10)
    // The step from the last sample to the first is one like all others.
    const steps = samples.map((value, i) => Math.abs(value - samples[(i + samples.length - 1) % samples.length]!))
    expect(steps[0]!).toBeLessThanOrEqual(steps.slice(1).reduce((most, step) => Math.max(most, step), 0))
    // No part of it is louder than the others, or one would hear it come round.
    const parts = [0, 1, 2, 3].map((n) => size(samples, (n * samples.length) / 4, ((n + 1) * samples.length) / 4))
    expect(Math.max(...parts)).toBeLessThan(Math.min(...parts) * 1.35)
  })
})

describe('rock walls', () => {
  it('throw a sound back a few times and then swallow it', () => {
    const echo = wallEcho(48_000, createRandom(4))
    expect(echo.length / 48_000).toBeLessThan(1.6)
    // Not at once: the walls are some metres away.
    expect(loudest(echo, 0, 48_000 * 0.012)).toBeLessThan(loudest(echo) * 0.1)
    expect(size(echo, 48_000 * 0.02, 48_000 * 0.3)).toBeGreaterThan(size(echo, 48_000 * 0.8, 48_000 * 1.1) * 8)
    expect(loudest(echo, echo.length - 50)).toBeLessThan(0.002)
  })
})
