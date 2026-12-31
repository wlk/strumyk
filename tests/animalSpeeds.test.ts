import { beforeAll, describe, expect, it } from 'vitest'
import { SEASONS } from '../src/config/settings'
import { paceOf, SKY_BIRDS, type SkyBird } from '../src/config/skyBirds'
import { turnBetween, vec3 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { planFlight } from '../src/game/flyover/flight'
import { Habitat } from '../src/sim/fauna/habitat'
import { individual } from '../src/sim/fauna/individual'
import { advance, move, secondsOf, setOut, stay, UP, type Animal, type Gait, type Waypoint } from '../src/sim/fauna/route'
import { WALKERS, type Runner } from '../src/sim/fauna/walking'
import { Wildlife } from '../src/sim/fauna/wildlife'
import { createLayout } from '../src/world/layout'
import { stillLevel } from '../src/world/pools'
import { halfWidth, streamDistance } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { TreeIndex } from '../src/world/woods'

const STEP = 1 / 60

type Range = readonly [least: number, most: number]
interface Real { /** Looking for food. */ readonly slow: Range; /** On the way from one place to another. */ readonly quick: Range; /** Frightened, in a forest. */ readonly flight: Range; /** The fastest that was ever measured. */ readonly top: number }
/** Metres per second. Where the numbers come from is written down in `docs/design/animals.md`. */
const REAL: Readonly<Record<Runner, Real>> = {
  squirrel: { slow: [0.2, 1], quick: [1.5, 3], flight: [2, 6], top: 5.6 },
  roeDeer: { slow: [0.2, 1.4], quick: [1.6, 3.5], flight: [6, 9], top: 16.7 },
  wildBoar: { slow: [0.28, 1], quick: [1.7, 2.8], flight: [5, 7], top: 11.1 },
  fox: { slow: [0.56, 1.2], quick: [1.7, 3.6], flight: [6, 8], top: 13.3 },
  hare: { slow: [0.3, 1], quick: [1.5, 3], flight: [6, 8], top: 15.6 },
  hedgehog: { slow: [0.07, 0.2], quick: [0.13, 0.5], flight: [0.5, 1], top: 2 },
  blackbird: { slow: [0.5, 1.2], quick: [1, 1.5], flight: [1, 2], top: 3 },
  mallards: { slow: [0.2, 0.4], quick: [0.4, 0.5], flight: [0.5, 0.7], top: 0.7 },
}

describe('how fast animals are', () => {
  it.each(Object.keys(REAL) as Runner[])('%s: as fast as real ones that look for food, go somewhere and flee', (kind) => {
    const [{ slow, quick, flight }, real] = [WALKERS[kind], REAL[kind]]
    for (const [[, speed], [least, most]] of [[slow, real.slow], [quick, real.quick], [flight, real.flight]] as const) {
      expect(speed).toBeGreaterThanOrEqual(least)
      expect(speed).toBeLessThanOrEqual(most)
    }
    expect(slow[1]).toBeLessThan(quick[1])
    expect(quick[1]).toBeLessThanOrEqual(flight[1])
    // The fastest of a kind, in the liveliest group.
    expect(flight[1] * 1.16).toBeLessThan(real.top)
  })
})

const goAlong = (points: readonly Waypoint[], gait: Gait, speed: number, look: (animal: Animal) => void): number => {
  let animal = setOut({ id: 1, look: 'fox', scale: 1, self: individual(createRandom(1), 'fox'), legs: [move(points, gait, speed)] })
  let steps = 0
  for (; animal.legs.length > 0 && steps < 60 * 120; steps++) {
    animal = advance(animal, STEP)
    look(animal)
  }
  return steps * STEP
}
/** Straight ahead, round a corner of a quarter turn with this radius, and straight on: a point every `every` metres. */
const corner = (radius: number, every = 0.2): readonly Waypoint[] => {
  const [straight, arc] = [15, (Math.PI / 2) * radius]
  return Array.from({ length: Math.ceil((2 * straight + arc) / every) + 1 }, (_, n) => {
    const at = n * every
    if (at < straight) return { at: vec3(at, 0, 0), up: UP }
    const turned = Math.min(1, (at - straight) / arc) * (Math.PI / 2)
    const on = Math.max(0, at - straight - arc)
    return { at: vec3(straight + Math.sin(turned) * radius, 0, (1 - Math.cos(turned)) * radius + on), up: UP }
  })
}

describe('birds on their way over the forest', () => {
  /** What radar has measured, metres per second: Alerstam 2007, table S1, with Bruderer and Boldt 2001. */
  const RADAR: Readonly<Record<SkyBird, readonly [slowest: number, fastest: number]>> = {
    swallow: [10, 11.3], pigeon: [16.3, 17.6], rook: [11.5, 13], raven: [14.3, 14.3], starling: [12.4, 16.2], fieldfare: [12.4, 13], mallard: [18.5, 19.7], heron: [11.2, 12.7],
    stork: [16, 16], eagle: [13.6, 13.6], crane: [13.6, 15], goose: [17, 19],
  }

  it.each(SKY_BIRDS)('%s: as fast as radar has seen it, and slower between trunks and in circles', (bird) => {
    const [slowest, fastest] = RADAR[bird]
    expect(paceOf(bird, 'over')).toBeGreaterThanOrEqual(slowest)
    expect(paceOf(bird, 'over')).toBeLessThanOrEqual(fastest)
    for (const manner of ['through', 'along', 'circles'] as const) expect(paceOf(bird, manner)).toBeLessThan(paceOf(bird, 'over'))
  })
})

describe('speed in bends', () => {
  const slowest = (points: readonly Waypoint[], gait: Gait, speed: number): number => {
    let least = Infinity
    goAlong(points, gait, speed, ({ speed: now, travelled }) => { if (travelled > 8 && travelled < 24) least = Math.min(least, now) })
    return least
  }

  it('who runs slows down for a sharp corner, and hardly for a wide one', () => {
    expect(slowest(corner(1), 'run', 7)).toBeLessThan(4)
    expect(slowest(corner(1), 'run', 7)).toBeGreaterThan(1.5)
    expect(slowest(corner(12), 'run', 7)).toBeGreaterThan(6.8)
  })

  it('at a walk only the sharpest corner matters', () => {
    expect(slowest(corner(3), 'walk', 0.8)).toBeCloseTo(0.8, 1)
    expect(slowest(corner(0.15), 'walk', 0.8)).toBeLessThan(0.7)
  })

  it('it brakes before the corner and is fast again behind it', () => {
    const speeds: (readonly [at: number, speed: number])[] = []
    goAlong(corner(1), 'run', 7, ({ travelled, speed }) => speeds.push([travelled, speed]))
    const at = (metres: number): number => speeds.find(([way]) => way >= metres)![1]
    expect(at(10)).toBeCloseTo(7, 1)
    expect(at(15)).toBeLessThan(5)
    expect(at(28)).toBeCloseTo(7, 1)
    // Nothing happens at once: the feet could not do it.
    for (let n = 1; n < speeds.length; n++) expect(Math.abs(speeds[n]![1] - speeds[n - 1]![1])).toBeLessThan(16 * STEP)
  })

  it('nobody turns faster than feet hold on the ground', () => {
    for (const [gait, speed, holds] of [['run', 8, 9], ['trot', 2.6, 5], ['walk', 0.9, 3]] as const) for (const radius of [0.5, 1, 2, 4, 8]) {
      let before: Animal | null = null
      goAlong(corner(radius), gait, speed, (animal) => {
        // Over a fifth of a second: the way is made of short straight pieces.
        if (!before) { before = animal; return }
        const passed = (animal.travelled - before.travelled) / Math.max(1e-6, animal.speed)
        if (passed < 0.2 || animal.travelled - before.travelled < 0.5) return
        const turned = Math.abs(turnBetween(Math.atan2(before.forward.z, before.forward.x), Math.atan2(animal.forward.z, animal.forward.x)))
        expect((turned / passed) * animal.speed, `${gait}, a bend of ${radius} m`).toBeLessThan(holds)
        before = animal
      })
    }
  })

  it('wings, fins and claws know no bends', () => {
    for (const gait of ['fly', 'swim', 'climb'] as const) expect(slowest(corner(0.5), gait, 3), gait).toBeCloseTo(3, 1)
  })

  it('it is known beforehand how long a way takes', () => {
    for (const [points, speed] of [[corner(1), 7], [corner(12), 5]] as const) {
      const took = goAlong(points, 'run', speed, () => undefined)
      const about = secondsOf([move(points, 'run', speed)])
      expect(about / took).toBeGreaterThan(0.85)
      expect(about / took).toBeLessThan(1.15)
    }
    expect(secondsOf([stay('graze', 4), stay('watch', 2)])).toBe(6)
  })
})

describe('the animals beside the way of the flight', () => {
  const layout = createLayout()
  let habitat: Habitat
  beforeAll(() => {
    habitat = new Habitat(layout, new TreeIndex(layout.trees), { heightAt: terrainHeight, surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? stillLevel(x) : null) })
  })

  it('are in no hurry: nobody is after them', () => {
    const flight = planFlight(layout)
    const kinds = { roe: 'roeDeer', fawn: 'roeDeer', boar: 'wildBoar', piglet: 'wildBoar', fox: 'fox', hare: 'hare' } as const
    let seen = 0
    for (const [n, season] of SEASONS.entries()) {
      const wildlife = new Wildlife(habitat, createRandom(n + 1))
      wildlife.configure({ season, weather: 'clear' })
      for (let time = 0; time < 240; time += 1 / 20) {
        const { x, y, z, yaw } = flight.poseAt(time + n * 70)
        wildlife.step(1 / 20, { x, z, yaw, eye: y, range: 78, isCamera: true })
        for (const { look, speed } of wildlife.animals) {
          const kind = Object.entries(kinds).find(([name]) => look.startsWith(name))?.[1]
          if (!kind) continue
          seen++
          expect(speed, look).toBeLessThanOrEqual(WALKERS[kind].quick[1] * 1.17)
        }
      }
    }
    expect(seen).toBeGreaterThan(1000)
  })
})
