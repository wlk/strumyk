import { describe, expect, it } from 'vitest'
import { LOOKS, type Look } from '../src/config/fauna'
import { createRandom } from '../src/core/random'
import { individual, type Individual } from '../src/sim/fauna/individual'

const many = (look: Look, count = 400): readonly Individual[] => {
  const random = createRandom(5)
  return Array.from({ length: count }, () => individual(random, look))
}
const spread = (values: readonly number[]): number => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length) / mean
}

describe('individuals', () => {
  it('are the same for the same seed', () => {
    expect(individual(createRandom(9), 'fox')).toEqual(individual(createRandom(9), 'fox'))
  })

  it('differ in every trait', () => {
    const [a, b] = many('roeDoe', 2)
    for (const trait of ['size', 'long', 'tall', 'wide', 'head', 'ears', 'tail', 'shade', 'warmth', 'patches', 'seed', 'carriage', 'tempo', 'shyness'] as const) expect(a![trait], trait).not.toBe(b![trait])
  })

  it('stay within what is natural', () => {
    for (const look of LOOKS) for (const one of many(look, 200)) {
      expect(one.size, look).toBeGreaterThan(0.75)
      expect(one.size, look).toBeLessThan(1.3)
      for (const part of [one.long, one.tall, one.wide, one.head]) {
        expect(part, look).toBeGreaterThan(0.84)
        expect(part, look).toBeLessThan(1.16)
      }
      expect(one.shade, look).toBeGreaterThan(0.45)
      expect(one.shade, look).toBeLessThan(1.6)
      expect(Math.abs(one.carriage), look).toBeLessThan(0.3)
    }
  })

  it('are mostly close to the average', () => {
    const sizes = many('boar').map(({ size }) => Math.abs(size - 1))
    expect(sizes.filter((off) => off < 0.09).length).toBeGreaterThan(sizes.length / 2)
  })

  it('vary most where nature does', () => {
    const shades = (look: Look): number => spread(many(look).map(({ shade }) => shade))
    // Buzzards and squirrels come in all shades, kingfishers look alike.
    expect(shades('buzzard')).toBeGreaterThan(2 * shades('kingfisher'))
    expect(shades('squirrel')).toBeGreaterThan(2 * shades('kingfisher'))
    expect(spread(many('roeBuck').map(({ antlers }) => antlers))).toBeGreaterThan(0.15)
  })
})
