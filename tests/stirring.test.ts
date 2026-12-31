import { describe, expect, it } from 'vitest'
import type { Look } from '../src/config/fauna'
import { vec3 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { noseOf } from '../src/sim/fauna/errands'
import { individual } from '../src/sim/fauna/individual'
import type { Animal } from '../src/sim/fauna/route'
import { Stirring, type Stir } from '../src/sim/fauna/stirring'

const STEP = 1 / 60
/** Somebody at a place who does one thing for a while, and what is heard and seen of it from the middle of the world. */
const during = (seconds: number, look: Look, patch: Partial<Animal>, here = { x: 0, z: 0 }): readonly Stir[] => {
  const stirring = new Stirring()
  const animal: Animal = {
    id: 1, look, scale: 1, self: individual(createRandom(1), look), pace: 1, position: vec3(6, 1, 0), before: vec3(6, 1, 0), forward: vec3(0, 0, 1), up: vec3(0, 1, 0),
    action: 'stand', tracks: false, speed: 0, travelled: 0, legs: [], progress: 0, ...patch,
  }
  return Array.from({ length: Math.round(seconds / STEP) }, (_, n) => stirring.step(STEP, [{ ...animal, travelled: animal.travelled + animal.speed * n * STEP }], here)).flat()
}

describe('what animals do to the ground', () => {
  it('is heard and seen with every stroke of the paws and every push of the snout', () => {
    const digs = during(6, 'fox', { action: 'dig' })
    expect(digs.length / 6).toBeGreaterThan(2)
    expect(digs.length / 6).toBeLessThan(6)
    expect(digs.every(({ act }) => act === 'dig')).toBe(true)
    const roots = during(6, 'boar', { action: 'root' })
    expect(roots.length / 6).toBeGreaterThan(0.7)
    expect(roots.length / 6).toBeLessThan(2)
  })

  it('happens where the nose and the paws are, not in the middle of the body', () => {
    for (const { position } of during(3, 'boar', { action: 'root' })) {
      expect(position.x).toBeCloseTo(6)
      expect(position.z).toBeCloseTo(noseOf('boar'), 1)
    }
    for (const { position } of during(3, 'fox', { action: 'dig' })) {
      expect(position.z).toBeGreaterThan(0.1)
      expect(position.z).toBeLessThan(noseOf('fox'))
    }
  })

  it('comes with their steps, the more the faster they are', () => {
    const [walks, runs] = [during(4, 'roeDoe', { action: 'walk', speed: 0.95 }), during(4, 'roeDoe', { action: 'run', speed: 7.5 })]
    expect(walks.length).toBeGreaterThan(3)
    expect(runs.length).toBeGreaterThan(walks.length)
    // No more than two or three a second, or it is no longer heard as steps.
    expect(runs.length / 4).toBeLessThan(5)
    expect(Math.max(...runs.map(({ strength }) => strength))).toBeGreaterThan(Math.max(...walks.map(({ strength }) => strength)))
  })

  it('is stronger the heavier somebody is, and a blackbird in the leaves is louder than its size', () => {
    const strengthOf = (look: Look, action: Animal['action']): number => during(4, look, { action })[0]!.strength
    expect(strengthOf('boar', 'root')).toBeGreaterThan(strengthOf('piglet', 'root'))
    expect(strengthOf('fox', 'dig')).toBeGreaterThan(strengthOf('squirrel', 'dig'))
    expect(strengthOf('blackbird', 'peck')).toBeGreaterThan(0.2)
  })

  it('is nothing for those that stand, sleep, fly or are too small', () => {
    for (const action of ['stand', 'watch', 'graze', 'sniff', 'sit', 'groom'] as const) expect(during(5, 'hare', { action })).toEqual([])
    expect(during(5, 'blackbird', { action: 'fly', speed: 9 })).toEqual([])
    expect(during(5, 'greatTit', { action: 'hop', speed: 0.5 })).toEqual([])
    expect(during(5, 'squirrel', { action: 'climb', speed: 1 })).toEqual([])
  })

  it('is not looked for where nobody could notice it', () => {
    expect(during(5, 'boar', { action: 'root' }, { x: 60, z: 0 })).toEqual([])
  })
})
