import { describe, expect, it } from 'vitest'
import { vec3, type Vec3 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import type { GameEvent } from '../src/game/events'
import { throwAtLens, type Looker } from '../src/render/onTheLens'
import { Lens, type MarkKind } from '../src/sim/lens'

/** Which events leave something on the lens. */

const LOOKER: Looker = { feet: vec3(0, 0, 0), eye: vec3(0, 1.64, 0), yaw: 0, treeAt: (id) => (id === 1 ? vec3(0.8, 0, 0) : vec3(12, 0, 0)) }
/** How many marks of a kind such an event leaves on average, and where they are. */
const after = (event: GameEvent, kind: MarkKind, times = 300): { readonly mean: number; readonly right: number; readonly up: number } => {
  let [count, right, up] = [0, 0, 0]
  for (let n = 1; n <= times; n++) {
    const lens = new Lens(createRandom(n))
    throwAtLens(event, lens, LOOKER, createRandom(n * 7))
    for (let k = 0; k < 40; k++) lens.step(1 / 60, { rain: 0, snow: 0, pitch: 0 })
    for (const mark of lens.marks) if (mark.kind === kind) { count++; right += mark.x; up += mark.y }
  }
  return { mean: count / times, right: right / Math.max(1, count), up: up / Math.max(1, count) }
}
const splash = (strength: number, position: Vec3): GameEvent => ({ type: 'splash', itemId: null, position, strength, size: 0.1, velocity: vec3(0, -1, 0), drops: [] })
const step = (surface: 'mud' | 'leaves' | 'water', pace: 'quiet' | 'walk' | 'run', position = LOOKER.feet): GameEvent => ({ type: 'step', surface, pace, position, leaves: 0 })
const brush = (face: { readonly position: Vec3; readonly leaves: number; readonly snow: number } | null): GameEvent =>
  ({ type: 'brush', position: LOOKER.feet, motion: vec3(0, 0, -1), sprinkles: [], leaves: 0.1, twigs: 0, face })

describe('on the lens', () => {
  it('a kick through water leaves a drop or two', () => {
    const { mean, up } = after(splash(0.41, vec3(0, 0.1, -0.5)), 'water')
    expect(mean).toBeGreaterThan(0.5)
    expect(mean).toBeLessThan(1.6)
    // It comes from below.
    expect(up).toBeLessThan(-0.2)
  })

  it('somebody who runs through the stream gets a drop now and then, who wades hardly ever, and who creeps never', () => {
    const [ran, waded, crept] = (['run', 'walk', 'quiet'] as const).map((pace) => after(step('water', pace), 'water').mean)
    // Four or five steps a second, and a drop stays for some seconds: more would be a window in the rain.
    expect(ran!).toBeGreaterThan(0.1)
    expect(ran!).toBeLessThan(0.25)
    expect(waded!).toBeGreaterThan(0)
    expect(waded!).toBeLessThan(0.08)
    expect(crept!).toBe(0)
    expect(after(step('water', 'run', vec3(5, 0, 0)), 'water').mean).toBe(0)
  })

  it('a stone that falls into the water further away leaves nothing', () => {
    expect(after(splash(1, vec3(0, 0, -4)), 'water').mean).toBe(0)
    expect(after(splash(1, vec3(0, 0, -1.5)), 'water').mean).toBeGreaterThan(0)
  })

  it('mud flies up from running boots, but not when somebody walks', () => {
    const { mean, up } = after(step('mud', 'run'), 'mud')
    expect(mean).toBeGreaterThan(0.07)
    expect(mean).toBeLessThan(0.25)
    expect(up).toBeLessThan(-0.2)
    expect(after(step('mud', 'walk'), 'mud').mean).toBe(0)
    expect(after(step('leaves', 'run'), 'mud').mean).toBe(0)
    expect(after(step('mud', 'run', vec3(5, 0, 0)), 'mud').mean).toBe(0)
  })

  it('mud that is thrown at wood spatters more than earth that is dug', () => {
    const [daub, dig] = (['daub', 'dig'] as const).map((action) => after({ type: 'soil', action, position: vec3(0, 1, -1), volume: 0.004 }, 'mud').mean)
    expect(daub!).toBeGreaterThan(dig!)
    expect(daub!).toBeLessThan(0.8)
  })

  it('drops or snow come down from a tree that is shaken above', () => {
    const shake = (treeId: number, drops: number, snow: number): GameEvent => ({ type: 'shake', treeId, drops, snow, strength: 1 })
    const [wet, snowy] = [after(shake(1, 0.8, 0), 'water'), after(shake(1, 0, 0.8), 'snow')]
    for (const { mean } of [wet, snowy]) {
      expect(mean).toBeGreaterThan(1)
      expect(mean).toBeLessThan(5)
    }
    expect(wet.up).toBeGreaterThan(0.1)
    expect(after(shake(2, 0.8, 0), 'water').mean).toBe(0)
  })

  it('a twig that brushes the face leaves a bit of itself now and then, on the side on which it is', () => {
    const right = vec3(0.3, 1.7, -0.1)
    const [leafy, bare] = [after(brush({ position: right, leaves: 1, snow: 0 }), 'leaf'), after(brush({ position: right, leaves: 0, snow: 0 }), 'twig')]
    for (const { mean, right: side } of [leafy, bare]) {
      expect(mean).toBeGreaterThan(0)
      // This comes sixty times a second while somebody goes on.
      expect(mean).toBeLessThan(0.08)
      expect(side).toBeGreaterThan(0.2)
    }
    expect(after(brush(null), 'leaf').mean).toBe(0)
  })

  it('a snowy twig leaves snow', () => {
    expect(after(brush({ position: vec3(-0.3, 1.7, -0.1), leaves: 0, snow: 1 }), 'snow').mean).toBeGreaterThan(0.02)
  })
})
