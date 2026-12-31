import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { distance, levelDistance, total } from '../src/core/math'
import { gazeOf } from '../src/game/ownPosture'
import { Simulation } from '../src/game/simulation'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { BodyWatch, type Faults } from './bodyWatch'
import { liveAtRandom } from './randomLife'
import { AT_ONCE, LAYOUT } from './roomRelay'

beforeAll(loadRapier)

/**
 * How many people live here, and for how many seconds. More of them find what is rarer: LIVES=56 SECONDS=45 npx vitest run naturalBody, and
 * with FIRST=56 others than the first ones.
 */
const asked = (name: string, usual: number): number => Number(process.env[name] ?? usual)
const [FIRST, LIVES, SECONDS] = [asked('FIRST', 0), asked('LIVES', 8), asked('SECONDS', 15)]
const SEEDS = Array.from({ length: LIVES }, (_, n) => FIRST + n)
/** People stumble, too, and nobody is as sudden as a mouse and four keys. But each kind of fault takes only this share of the time, and all of them together that one. */
const MOST = { each: 0.05, any: 0.35 } as const
/** Nothing flips round: no bone is faster than people can be by more than this, radians per second. Half a circle in one step is 188. */
const FLIPS = 60

/** What went wrong in how many pictures, and the worst of it. */
interface Found { readonly times: number; readonly by: number; readonly where: string }
interface Lived { readonly pictures: number; readonly wrong: number; readonly found: ReadonlyMap<string, Found> }

const live = (seed: number): Lived => {
  const found = new Map<string, Found>()
  let [pictures, wrong] = [0, 0]
  const note = (faults: Faults, where: string): void => {
    pictures++
    if (faults.size > 0) wrong++
    for (const [what, by] of faults) {
      const { times, by: worst, where: there } = found.get(what) ?? { times: 0, by: 0, where }
      found.set(what, { times: times + 1, by: Math.max(by, worst), where: by > worst ? where : there })
    }
  }
  const [own, theirs] = [new BodyWatch(), new BodyWatch()]
  liveAtRandom({ seed, seconds: SECONDS }, (moment) => {
    const where = `life ${seed} after ${moment.time.toFixed(2)} s`
    note(own.see(moment.own), where)
    if (moment.theirs) note(theirs.see(moment.theirs), `${where}, seen by others`)
  })
  return { pictures, wrong, found }
}
const LIVED = new Map<number, Lived>()
/** Nobody lives twice: what went wrong is kept for the test that looks at all lives together. */
const lifeOf = (seed: number): Lived => {
  const life = LIVED.get(seed) ?? live(seed)
  LIVED.set(seed, life)
  return life
}
const together = (lives: readonly Lived[]): Lived => {
  const found = new Map<string, Found>()
  for (const [what, one] of lives.flatMap((life) => [...life.found])) {
    const before = found.get(what)
    const { by, where } = before && before.by >= one.by ? before : one
    found.set(what, { times: one.times + (before?.times ?? 0), by, where })
  }
  return { pictures: total(lives.map(({ pictures }) => pictures)), wrong: total(lives.map(({ wrong }) => wrong)), found }
}
/** All faults, the most frequent ones first: per mille of the time, by how much the worst was too far, and where. */
const tableOf = ({ pictures, found }: Lived): string => [...found].toSorted(([, a], [, b]) => b.times - a.times)
  .map(([what, { times, by, where }]) => `${what.padEnd(22)} ${((1000 * times) / pictures).toFixed(1).padStart(6)} ${by.toFixed(3).padStart(8)}  ${where}`).join('\n')

describe('somebody who does anything that people can do here, at any moment', () => {
  // One test for each life: a slow computer needs half a minute for it, and minutes for all of them.
  it.each(SEEDS)('never flips round, life %d', (seed) => {
    const { pictures, found } = lifeOf(seed)
    expect(pictures).toBeGreaterThan(SECONDS * 60)
    for (const [what, { by, where }] of found) if (what.endsWith(' turns')) expect(by, `${what} too fast in ${where}`).toBeLessThan(FLIPS)
  })

  it('moves like people do, by themselves and as others see them', () => {
    const lived = together(SEEDS.map(lifeOf))
    const { pictures, wrong, found } = lived
    if (process.env.LIVES) console.log(`${(100 * wrong / pictures).toFixed(1)} % of ${pictures} pictures\n${tableOf(lived)}`)
    for (const [what, { times, where }] of found) expect(times / pictures, `${what}, the worst in ${where}`).toBeLessThan(MOST.each)
    expect(wrong / pictures).toBeLessThan(MOST.any)
  }, 180_000)
})

describe('a body that is drawn twice at the same moment', () => {
  it('stays whole, and where it is', () => {
    liveAtRandom({ seed: 2, seconds: 10 }, ({ own, theirs, time }) => {
      for (const seen of [own, theirs]) for (const [bone, { position, rotation }] of seen?.figure.update(seen.posture, 0) ?? []) {
        expect([...Object.values(position), ...Object.values(rotation)].every(Number.isFinite), `${bone} after ${time.toFixed(2)} s`).toBe(true)
        expect(distance(position, seen!.pose.get(bone)!.position), `${bone} after ${time.toFixed(2)} s`).toBeLessThan(0.05)
      }
    })
  })
})

describe('somebody who crouches while they pick something up', () => {
  // Seconds after they began to bend down for it.
  it.each([0.3, 0.4, 0.5])('%s s later goes down once, not twice: the head stays above the grass', (late) => {
    const sim = new Simulation(LAYOUT, { ...DEFAULT_SETTINGS, weatherChanges: false }, AT_ONCE, 1)
    const { x, z } = sim.player.feet
    const [stone] = [...sim.physics.items.values()].filter(({ kind, mass }) => kind === 'rock' && mass > 0.5 && mass < 4)
      .toSorted((a, b) => levelDistance(a.body.translation(), { x, z }) - levelDistance(b.body.translation(), { x, z }))
    const lies = stone!.body.translation()
    // The stone lies 0.7 m ahead of the feet.
    sim.teleport(lies.x, lies.z + 0.7)
    sim.gear.hands.take(stone!.id, lies)
    let lowest = Infinity
    for (let time = 0; time < 1.5; time += STEP) {
      sim.step({ ...IDLE, crouch: time > late }, -0.9)
      const { feet } = sim.player
      lowest = Math.min(lowest, gazeOf(sim, 0, -0.9).eye.y - feet.y)
    }
    expect(sim.gear.hands.item).toBe(stone)
    // Somebody who crouches has their eyes 0.86 m above the feet, and a head that nods is a little lower.
    expect(lowest).toBeGreaterThan(0.6)
    sim.dispose()
  })
})
