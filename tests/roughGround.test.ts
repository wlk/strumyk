import { describe, expect, it } from 'vitest'
import type { Look } from '../src/config/fauna'
import { MODELS } from '../src/render/animals/models'
import { legJoints, LEGS } from '../src/render/animals/quadruped'
import type { Animal } from '../src/sim/fauna/route'
import { LEG, stage, type Land, type Picture } from './animalStage'

/**
 * How far a leg swings at its top joint, and how far it goes out to the side, radians: some more than any does on a meadow, and on a bank, where an
 * elbow points back and a little up. Beyond that a body looks broken. Those that were stuck had their legs turned over, by three radians.
 */
const HEALTHY = { swung: 1.75, onBank: 2.5, out: 0.75 } as const
const LOOKS = ['roeDoe', 'boar', 'fox', 'hare'] as const satisfies readonly Look[]

const widest = (pictures: readonly Picture[], of: (picture: Picture) => number): number => Math.max(...pictures.map((picture) => Math.abs(of(picture))))
const expectHealthyLegs = (pictures: readonly Picture[], what = '', most: number = HEALTHY.swung): void => {
  LEGS.forEach((name, n) => {
    expect(widest(pictures, ({ swung }) => swung[n]![0]), `${what} ${name} swings`).toBeLessThan(most)
    expect(widest(pictures, ({ swung }) => swung[n]![1]), `${what} ${name} goes out`).toBeLessThan(HEALTHY.out)
  })
}
/** How high the chest is above the place of the body. */
const chestOver = ({ chest, at }: Picture): number => chest[1] - at[1]
/** Where the soles are at rest: ahead of the middle and to its right. */
const homesOf = (look: Look) => {
  const { joints } = MODELS[look].body()
  return LEGS.map((leg) => { const { at: [x, , z = 0] } = joints.find(({ name }) => name === legJoints(leg)[3])!; return [x, z] as const })
}

describe('animals where the ground falls away below a foot', () => {
  const PITS = LOOKS.flatMap((look) => LEGS.map((leg, n) => ({ look, leg, n })))

  it.each(PITS)('$look, a deep hole where its $leg would stand: it stands beside the hole as it stands on a meadow', ({ look, n }) => {
    const tall = LEG[look]!
    const [x, z] = homesOf(look)[n]!
    const pit: Land = (px, pz) => (Math.hypot(px - x, pz - z) < tall * 0.24 ? -1.5 * tall : 0)
    for (const action of ['stand', 'graze'] as const) {
      const level = stage(look).go(action, 0, 2).at(-1)!
      const pictures = stage(look, [1, 1, 1], pit).go(action, 0, 2)
      const last = pictures.at(-1)!
      expectHealthyLegs(pictures, action)
      expect(chestOver(last) - chestOver(level), action).toBeGreaterThan(-0.16 * tall)
      expect(Math.abs(last.leaning), action).toBeLessThan(0.16)
      expect(Math.abs(last.tipped[0] - level.tipped[0]), action).toBeLessThan(0.2)
      expect(last.above.filter((y) => y < 0.03 * tall).length, `${action}: feet on the ground`).toBeGreaterThanOrEqual(3)
      // Nobody stands on air for long either: the foot finds a place, or hangs no lower than a leg reaches.
      expect(Math.min(...last.soles.map(([, y]) => y)), action).toBeGreaterThan(-0.4 * tall)
    }
  })

  it.each(LOOKS)('%s, along the edge of a bank: it neither leans over nor sinks', (look) => {
    const tall = LEG[look]!
    // Whatever is to its right by more than a hand's breadth is a leg and a half lower.
    const edge: Land = (_, z) => (z > 0.12 * tall ? -1.5 * tall : 0)
    for (const [action, speed] of [['walk', 0.9], ['stand', 0]] as const) {
      const level = stage(look).go(action, speed, 3).slice(-60)
      const pictures = stage(look, [1, 1, 1], edge).go(action, speed, 3)
      expectHealthyLegs(pictures, action)
      const lowest = Math.min(...pictures.slice(-60).map(chestOver))
      expect(lowest - Math.min(...level.map(chestOver)), action).toBeGreaterThan(-0.22 * tall)
      expect(widest(pictures.slice(-60), ({ leaning }) => leaning), action).toBeLessThan(0.3)
    }
  })

  const BANKS = LOOKS.flatMap((look) => ([['walk', 1], ['trot', 2.6], ['run', 6]] as const).map(([action, speed]) => ({ look, action, speed })))
  it.each(BANKS)('$look, $action, down into a brook with steep banks and up again: its legs stay whole', ({ look, action, speed }) => {
    const tall = LEG[look]!
    // Banks as high as its legs, twice as steep as anybody walks by choice.
    const brook: Land = (x) => -tall * Math.min(1, Math.max(0, (x - 3) / (tall * 0.5)), Math.max(0, (6 - x) / (tall * 0.5)))
    for (const dt of [1 / 60, 1 / 25]) {
      const pictures = stage(look, [1, 1, 1], brook).go(action, speed, 7 / speed + 0.8, 0, dt)
      expectHealthyLegs(pictures, '', HEALTHY.onBank)
      for (const { at, chest } of pictures) {
        expect(chest[1] - at[1], `at ${at[0].toFixed(2)}`).toBeGreaterThan(0.3 * tall)
        expect(chest[1] - at[1], `at ${at[0].toFixed(2)}`).toBeLessThan(2.6 * tall)
      }
    }
  })
})

describe('animals in slow pictures', () => {
  const RUNS: readonly (readonly [Look, Animal['action'], number])[] = [['squirrel', 'run', 4.2], ['squirrel', 'hop', 1.7], ['hare', 'run', 9], ['fox', 'run', 7], ['roeDoe', 'run', 8], ['piglet', 'trot', 2.6]]
  const SLOPES = [['level', 0], ['uphill', 0.6], ['downhill', -0.6]] as const

  it.each(RUNS.flatMap(([look, action, speed]) => SLOPES.map(([where, rise]) => ({ look, action, speed, where, rise }))))('$look, $action, $where: however few pictures there are, the body stays above its feet', ({ look, action, speed, rise }) => {
    const land: Land = (x) => x * rise
    const usual = stage(look, [1, 1, 1], land).go(action, speed, 3).slice(-60).map(chestOver)
    const [low, high] = [Math.min(...usual), Math.max(...usual)]
    for (const perSecond of [30, 20, 12, 5]) {
      const pictures = stage(look, [1, 1, 1], land).go(action, speed, 3, 0, 1 / perSecond)
      expectHealthyLegs(pictures, `${perSecond} pictures a second:`, rise > 0 ? HEALTHY.onBank : HEALTHY.swung)
      for (const picture of pictures.slice(-perSecond)) {
        expect(chestOver(picture), `${perSecond} pictures a second`).toBeGreaterThan(low - 0.25 * LEG[look]!)
        expect(chestOver(picture), `${perSecond} pictures a second`).toBeLessThan(high + 0.35 * LEG[look]!)
      }
    }
  })

  it.each(RUNS)('%s, %s: a picture that takes long breaks nobody', (look, action, speed) => {
    const land: Land = (x, z) => x * 0.4 + z * 0.2
    const { go } = stage(look, [1, 1, 1], land)
    const before = go(action, speed, 2).slice(-60)
    const slow = go(action, speed, 0.25, 0, 0.25)
    const after = go(action, speed, 0.6)
    expectHealthyLegs([...slow, ...after], '', HEALTHY.onBank)
    for (const picture of after.slice(-15)) expect(chestOver(picture)).toBeGreaterThan(Math.min(...before.map(chestOver)) - 0.1 * LEG[look]!)
  })
})
