import { describe, expect, it } from 'vitest'
import { createRandom } from '../src/core/random'
import { Habitat } from '../src/sim/fauna/habitat'
import { individual } from '../src/sim/fauna/individual'
import { advance, move, setOut, UP, type Gait } from '../src/sim/fauna/route'
import { runAway } from '../src/sim/fauna/escape'
import { findWay, onGround, STEP as POINT, WALKERS, type Place, type Scene } from '../src/sim/fauna/walking'
import { TreeIndex } from '../src/world/woods'
import { range } from './measures'

const STEP = 1 / 60
/** A place without trees, walls and water. */
const HERE: Place = { x: 250, z: -40 }

/** Level, then a slope with this rise per run, and level again. */
const hill = (rise: number) => (x: number): number => rise * Math.min(20, Math.max(0, x - HERE.x - 4))

describe('speed on steep ground', () => {
  /** Metres per second in the middle of the slope and on level ground. */
  const speedsOf = (gait: Gait, speed: number, rise: number): readonly [slope: number, level: number] => {
    const height = hill(rise)
    const points = Array.from({ length: 80 }, (_, n) => ({ at: { x: HERE.x + n * 0.5, y: height(HERE.x + n * 0.5), z: HERE.z }, up: UP }))
    let animal = setOut({ id: 1, look: 'roeDoe', scale: 1, self: individual(createRandom(1), 'roeDoe'), legs: [move(points, gait, speed)] })
    const speeds = { slope: 0, level: 0 }
    for (let n = 0; n < 60 * 120 && animal.legs.length > 0; n++) {
      animal = advance(animal, STEP)
      if (animal.position.x > HERE.x + 14 && animal.position.x < HERE.x + 16) speeds.slope = animal.speed
      if (animal.position.x > HERE.x + 32 && animal.position.x < HERE.x + 33) speeds.level = animal.speed
    }
    return [speeds.slope, speeds.level]
  }

  it.each([['walk', 1.05], ['hop', 1.1], ['trot', 3]] as const)('who goes at a %s is slower up and down a slope', (gait, speed) => {
    for (const rise of [0.55, -0.55]) {
      const [slope, level] = speedsOf(gait, speed, rise)
      expect(level).toBeCloseTo(speed, 1)
      expect(slope).toBeLessThan(level * 0.8)
      expect(slope).toBeGreaterThan(level * 0.4)
    }
  })

  it('the steeper, the slower, and a gentle slope is no obstacle', () => {
    const [gentle, steep, steepest] = [0.15, 0.4, 0.7].map((rise) => speedsOf('walk', 1.05, rise)[0])
    expect(gentle).toBeGreaterThan(1.05 * 0.85)
    expect(steep).toBeLessThan(gentle!)
    expect(steepest).toBeLessThan(steep!)
  })

  it('who flees loses little, and who climbs or flies nothing', () => {
    expect(speedsOf('run', 8.5, 0.55)[0]).toBeGreaterThan(8.5 * 0.75)
    for (const gait of ['climb', 'fly', 'glide', 'swim'] as const) expect(speedsOf(gait, 1.5, 0.55)[0], gait).toBeCloseTo(1.5, 1)
  })
})

describe('ways over steep ground', () => {
  const sceneOn = (heightAt: (x: number, z: number) => number): Scene => ({
    habitat: new Habitat({ trees: [], boulders: [], wood: [] }, new TreeIndex([]), { heightAt, surfaceAt: () => null }),
    watcher: { x: HERE.x - 25, z: HERE.z, yaw: -Math.PI / 2, speedX: 0, speedZ: 0, range: 70 }, random: createRandom(4), isFrozen: false,
  })
  const risesOf = (way: readonly Place[], heightAt: (x: number, z: number) => number): readonly number[] =>
    way.slice(1).map(({ x, z }, n) => Math.abs(heightAt(x, z) - heightAt(way[n]!.x, way[n]!.z)) / POINT)

  it('a deer goes up a steep hill slantwise, and gets there', () => {
    const height = hill(0.6)
    const way = findWay(sceneOn(height), WALKERS.roeDeer, HERE, () => 0, 40)
    expect(Math.max(...risesOf(way, height))).toBeLessThan(0.45)
    expect(height(way.at(-1)!.x)).toBeGreaterThan(4)
  })

  it('it does not change sides at every step, although now one and now the other is a little shorter', () => {
    const height = hill(0.6)
    // Where it wants to go lies a little to the left, then to the right, and so on: every way wavers like that among trees.
    const wavers = ({ x }: Place): number => 0.12 * Math.sign(Math.sin(x * 4))
    const way = findWay(sceneOn(height), WALKERS.roeDeer, HERE, wavers, 40)
    const slope = way.filter(({ x }) => x > HERE.x + 5 && x < HERE.x + 23)
    const headings = slope.slice(1).map(({ x, z }, n) => Math.atan2(z - slope[n]!.z, x - slope[n]!.x))
    expect(headings.length).toBeGreaterThan(30)
    expect(Math.min(...headings.map(Math.abs))).toBeGreaterThan(0.5)
    const sides = headings.slice(1).filter((heading, n) => Math.sign(heading) !== Math.sign(headings[n]!))
    expect(sides.length).toBeLessThan(3)
  })

  it('where it is not steep it goes straight on, as before', () => {
    const way = findWay(sceneOn(hill(0.25)), WALKERS.roeDeer, HERE, () => 0, 20)
    expect(range(way.map(({ z }) => z))).toBeLessThan(1e-9)
  })

  it('who flees goes up steeper than somebody who has time, but does not run straight up the hill either', () => {
    const height = hill(0.6)
    const steepest = (isChased: boolean): number => {
      const way = runAway(sceneOn(height), 'roeDeer', HERE, 0, isChased)!.flatMap((leg) => (leg.type === 'move' ? leg.points : []))
      return Math.max(...way.slice(1).map(({ at }, n) => Math.abs(at.y - way[n]!.at.y) / Math.max(0.05, Math.hypot(at.x - way[n]!.at.x, at.z - way[n]!.at.z))))
    }
    expect(steepest(true)).toBeLessThan(0.55)
    expect(steepest(false)).toBeLessThan(steepest(true) + 1e-9)
  })

  it('the way follows the ground', () => {
    const height = hill(0.6)
    const scene = sceneOn(height)
    for (const { at } of onGround(scene, WALKERS.roeDeer, findWay(scene, WALKERS.roeDeer, HERE, () => 0, 40))) expect(Math.abs(at.y - height(at.x))).toBeLessThan(0.15)
  })
})
