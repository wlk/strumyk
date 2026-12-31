import { describe, expect, it } from 'vitest'
import type { Look } from '../src/config/fauna'
import { noseOf } from '../src/sim/fauna/errands'
import type { Animal } from '../src/sim/fauna/route'
import { LEG, stage, STEP, type Picture, type Place } from './animalStage'

/** How animals look while they sniff, dig, root, drink and wash. */

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length
const spread = (values: readonly number[]): number => Math.max(...values) - Math.min(...values)
const apart = (a: Place, b: Place): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** What it looks like when it has done something for a while. */
const settled = (look: Look, action: Animal['action'], seconds = 2): readonly Picture[] => {
  const animal = stage(look)
  animal.go(action, 0, 2)
  return animal.go(action, 0, seconds)
}

describe('the nose', () => {
  it.each(['roeDoe', 'fawn', 'boar', 'piglet', 'fox', 'hare', 'squirrel', 'hedgehog'] as const)('of a %s is at the ground when it sniffs, where its errands expect it', (look) => {
    const muzzles = settled(look, 'sniff').map(({ muzzle }) => muzzle)
    expect(mean(muzzles.map(([x]) => x))).toBeGreaterThan(noseOf(look) - 0.07)
    expect(mean(muzzles.map(([x]) => x))).toBeLessThan(noseOf(look) + 0.07)
    const heights = muzzles.map(([, y]) => y)
    expect(mean(heights)).toBeLessThan(Math.max(0.05, LEG[look]! * 0.2))
    // It never goes into the ground.
    expect(Math.min(...heights)).toBeGreaterThan(-0.02)
  })

  it('goes to and fro over what it smells', () => {
    for (const look of ['fox', 'roeDoe', 'squirrel'] as const) {
      const sides = settled(look, 'sniff', 3).map(({ muzzle }) => muzzle[2])
      expect(spread(sides), look).toBeGreaterThan(LEG[look]! * 0.12)
    }
  })

  it('stays low on the way when it follows a scent', () => {
    for (const [look, speed] of [['fox', 0.9], ['boar', 0.75], ['hedgehog', 0.12]] as const) {
      const [usual, tracking] = [false, true].map((tracks) => {
        const animal = stage(look)
        animal.go('walk', speed, 2, 0, STEP, tracks)
        return animal.go('walk', speed, 2, 0, STEP, tracks)
      }) as [readonly Picture[], readonly Picture[]]
      const height = (pictures: readonly Picture[]): number => mean(pictures.map(({ muzzle, at }) => muzzle[1] - at[1]))
      expect(height(tracking), look).toBeLessThan(height(usual) * (look === 'hedgehog' ? 0.9 : 0.5))
      expect(height(tracking), look).toBeLessThan(LEG[look]! * 0.6)
      // Its feet do not care.
      expect(Math.max(...tracking.flatMap(({ above }) => above.map(Math.abs)))).toBeLessThan(LEG[look]! * 0.4)
    }
  })
})

describe('a head', () => {
  const speeds = (pictures: readonly Picture[]): readonly number[] => pictures.slice(1).map(({ head }, n) => apart(head, pictures[n]!.head) / STEP)

  it('goes down to feed in about a second, and comes up faster if somebody is heard', () => {
    const deer = stage('roeDoe')
    const [up] = deer.go('stand', 0, 2).slice(-1)
    const down = deer.go('graze', 0, 2)
    const alarmed = deer.go('watch', 0, 2)
    const low = mean(down.slice(-20).map(({ head }) => head[1]))
    const [half, back] = [(up!.head[1] + low) / 2, (alarmed.at(-1)!.head[1] + low) / 2]
    const lowered = down.findIndex(({ head }) => head[1] < half) * STEP
    const raised = alarmed.findIndex(({ head }) => head[1] > back) * STEP
    expect(lowered).toBeGreaterThan(0.2)
    expect(lowered).toBeLessThan(0.6)
    expect(raised).toBeLessThan(lowered)
    expect(raised).toBeGreaterThan(0.07)
    // Before, it was down within a tenth of a second.
    expect(Math.max(...speeds(down))).toBeLessThan(3)
  })

  it('never jumps from one thing to the next', () => {
    const jerk = (look: Look, actions: readonly Animal['action'][]): number => {
      const animal = stage(look)
      animal.go(actions[0]!, 0, 1)
      const pictures = actions.flatMap((action) => animal.go(action, action === 'walk' ? 0.8 : 0, 1.2))
      const all = speeds(pictures)
      return Math.max(...all.slice(1).map((speed, n) => Math.abs(speed - all[n]!)))
    }
    // How much faster it is from one picture to the next, m/s.
    expect(jerk('fox', ['stand', 'sniff', 'dig', 'sniff', 'walk', 'watch', 'stand'])).toBeLessThan(0.6)
    expect(jerk('hare', ['stand', 'graze', 'groom', 'sit', 'graze', 'watch'])).toBeLessThan(0.6)
    expect(jerk('boar', ['walk', 'root', 'sniff', 'walk', 'root', 'watch'])).toBeLessThan(0.6)
  })
})

describe('somebody who digs', () => {
  it.each(['fox', 'squirrel', 'hedgehog', 'roeDoe'] as const)('%s: the front paws scrape in turn, and the hind feet stand', (look) => {
    const pictures = settled(look, 'dig', 3)
    const leg = LEG[look]!
    for (const n of [0, 1]) {
      const ahead = pictures.map(({ soles }) => soles[n]![0])
      expect(spread(ahead), `paw ${n}`).toBeGreaterThan(leg * 0.3)
      expect(spread(ahead), `paw ${n}`).toBeLessThan(leg * 0.8)
      // Backwards on the ground, and forward above it.
      const lifts = pictures.map(({ above }) => above[n]!)
      expect(Math.max(...lifts)).toBeGreaterThan(leg * 0.08)
      const strokes = lifts.filter((lift, k) => k > 0 && lift > leg * 0.05 && lifts[k - 1]! <= leg * 0.05).length / 3
      expect(strokes).toBeGreaterThan(1.5)
      expect(strokes).toBeLessThan(9)
    }
    // One of them is always on the ground.
    expect(pictures.filter(({ above }) => above[0]! > leg * 0.06 && above[1]! > leg * 0.06).length / pictures.length).toBeLessThan(0.05)
    for (const n of [2, 3]) expect(spread(pictures.map(({ soles }) => soles[n]![0]))).toBeLessThan(leg * 0.02)
  })

  it('keeps the nose close to the hole', () => {
    for (const { muzzle, soles } of settled('fox', 'dig')) {
      expect(muzzle[1]).toBeLessThan(0.2)
      expect(muzzle[0] - Math.max(soles[0]![0], soles[1]![0])).toBeLessThan(0.35)
    }
  })

  it('stands on all four again when it is done, and walks on without a jump', () => {
    const fox = stage('fox')
    fox.go('dig', 0, 1.37)
    const after = fox.go('sniff', 0, 2)
    expect(Math.max(...after.at(-1)!.above.map(Math.abs))).toBeLessThan(0.02)
    fox.go('dig', 0, 1.13)
    const walks = fox.go('walk', 0.9, 1)
    const speeds = walks.slice(1).flatMap(({ soles }, n) => soles.map((sole, k) => apart(sole, walks[n]!.soles[k]!) / STEP))
    expect(Math.max(...speeds)).toBeLessThan(5)
  })
})

it('a boar that roots pushes and heaves with its snout', () => {
  const pictures = settled('boar', 'root', 4)
  const heights = pictures.map(({ muzzle }) => muzzle[1])
  expect(Math.min(...heights)).toBeGreaterThan(-0.09)
  expect(mean(heights)).toBeLessThan(0.1)
  expect(spread(heights)).toBeGreaterThan(0.06)
  // About once in a second.
  const middle = mean(heights)
  const heaves = heights.filter((height, n) => n > 0 && height > middle && heights[n - 1]! <= middle).length / 4
  expect(heaves).toBeGreaterThan(0.6)
  expect(heaves).toBeLessThan(2.5)
})

it.each(['hare', 'squirrel'] as const)('a %s that washes sits on its hind legs, with both paws at its face', (look) => {
  const pictures = settled(look, 'groom')
  const leg = LEG[look]!
  for (const { muzzle, soles, tipped } of pictures) {
    expect(tipped[0]).toBeGreaterThan(0.4)
    for (const n of [0, 1]) {
      expect(soles[n]![1], 'paw').toBeGreaterThan(leg * 0.5)
      expect(apart(soles[n]!, muzzle), 'from the paw to the nose').toBeLessThan(leg * 1.2)
    }
  }
  // They are busy.
  expect(spread(pictures.map(({ soles }) => soles[0]![1]))).toBeGreaterThan(leg * 0.08)
})
