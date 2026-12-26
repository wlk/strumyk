import { describe, expect, it } from 'vitest'
import { noiseGrain, toneGrain } from '../src/audio/grains'
import { createRandom } from '../src/core/random'

const RATE = 48_000
const loudest = (samples: Float32Array, from = 0, to = samples.length): number => {
  let most = 0
  for (let i = from; i < to; i++) most = Math.max(most, Math.abs(samples[i]!))
  return most
}

describe('sound grains', () => {
  const grains = {
    bubble: toneGrain(RATE, { from: 600, to: 800, seconds: 0.05, shape: 'sine' }),
    knock: toneGrain(RATE, { from: 260, to: 220, seconds: 0.13, shape: 'triangle' }),
    step: noiseGrain(RATE, 0.16, 0.012, createRandom(3)),
  }

  it.each(Object.entries(grains))('%s starts and ends in silence, so it never clicks', (_, samples) => {
    expect(Math.abs(samples[0]!)).toBeLessThan(0.001)
    expect(loudest(samples, samples.length - 40)).toBeLessThan(0.003)
    expect(loudest(samples)).toBeGreaterThan(0.6)
    expect(loudest(samples)).toBeLessThanOrEqual(1)
  })

  it('has the asked length and is loudest right after the attack', () => {
    expect(grains.step.length).toBe(Math.round(0.16 * RATE))
    const attack = Math.round(0.012 * RATE)
    expect(loudest(grains.step, attack - 200, attack + 200)).toBeGreaterThan(loudest(grains.step, 3 * attack) * 1.5)
  })

  it('a tone glides from one pitch to the other', () => {
    const crossings = (a: Float32Array, from: number, to: number) => {
      let n = 0
      for (let i = from + 1; i < to; i++) if (a[i - 1]! < 0 !== a[i]! < 0) n++
      return n / 2 / ((to - from) / RATE)
    }
    const glide = toneGrain(RATE, { from: 500, to: 1000, seconds: 0.4, shape: 'sine' })
    expect(crossings(glide, 0, 2400)).toBeGreaterThan(450)
    expect(crossings(glide, 0, 2400)).toBeLessThan(580)
    expect(crossings(glide, glide.length - 2400, glide.length)).toBeGreaterThan(900)
  })
})
