import { beforeAll, describe, expect, it } from 'vitest'
import { levelDistance, turnBetween } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { runAway } from '../src/sim/fauna/escape'
import { Habitat } from '../src/sim/fauna/habitat'
import { lengthOf, secondsOf, type Leg, type Move } from '../src/sim/fauna/route'
import { crossView, findWay, onGround, toward, WALKERS, type Place, type Runner, type Scene } from '../src/sim/fauna/walking'
import { createLayout, type Layout, type TreePlacement } from '../src/world/layout'
import { stillLevel } from '../src/world/pools'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { UPROOTED } from '../src/world/uprooted'
import { TreeIndex } from '../src/world/woods'

/** Somewhere without walls and water. */
const HERE: Place = { x: 250, z: -40 }
const layout = createLayout()
let forest: Habitat

beforeAll(() => {
  forest = new Habitat(layout, new TreeIndex(layout.trees), {
    heightAt: terrainHeight, surfaceAt: (x, z) => (Math.abs(streamDistance(x, z)) < halfWidth(x) ? stillLevel(x) : null),
  })
})

/** A meadow, or a hillside, with nothing on it but these trees. */
const sceneWith = (trees: readonly TreePlacement[], heightAt: (x: number, z: number) => number = () => 0, seed = 4): Scene => ({
  habitat: new Habitat({ trees, boulders: [], wood: [] } as unknown as Layout, new TreeIndex(trees), { heightAt, surfaceAt: () => null }),
  watcher: { x: HERE.x - 14, z: HERE.z, yaw: -Math.PI / 2, speedX: 2, speedZ: 0, range: 70 }, random: createRandom(seed), isFrozen: false,
})
const treeAt = (x: number, z: number, scale = 1): TreePlacement => ({ ...layout.trees.find(({ species }) => species === 0)!, x, z, y: 0, scale })

/** Direction of every piece of a way. */
const headings = (way: readonly Place[]): readonly number[] => way.slice(1).map((b, n) => toward(way[n]!, b))
const turns = (way: readonly Place[]): readonly number[] => headings(way).slice(1).map((heading, n) => Math.abs(turnBetween(headings(way)[n]!, heading)))
const placesOf = ({ points }: Move): readonly Place[] => points.map(({ at }) => at)
const movesOf = (legs: readonly Leg[]): readonly Move[] => legs.filter((leg): leg is Move => leg.type === 'move')
const wayOf = (legs: readonly Leg[]): readonly Place[] => movesOf(legs).flatMap((leg, n) => placesOf(leg).slice(n === 0 ? 0 : 1))

describe('ways through the forest', () => {
  it('who sees a trunk ahead goes around it in a wide bend that begins long before it', () => {
    const scene = sceneWith([treeAt(HERE.x + 10, HERE.z + 0.05)])
    const way = findWay(scene, { ...WALKERS.roeDeer, shy: 0 }, HERE, () => 0, 20)
    // It has left the straight line two metres before the trunk already.
    const before = way.filter(({ x }) => x > HERE.x + 7.4 && x < HERE.x + 8.4)
    expect(before.length).toBeGreaterThan(0)
    expect(Math.min(...before.map(({ z }) => Math.abs(z - HERE.z)))).toBeGreaterThan(0.15)
    expect(Math.max(...turns(way))).toBeLessThan(0.45)
    expect(way.every((at) => scene.habitat.isFree(at.x, at.z, WALKERS.roeDeer.room))).toBe(true)
  })

  it('there are no sharp corners in the ways of the animals that come', () => {
    let [corners, places] = [0, 0]
    for (let seed = 1; seed < 60; seed++) for (const kind of ['roeDeer', 'fox', 'hare', 'wildBoar'] as const) {
      const x = 20 + seed * 9
      const scene: Scene = { habitat: forest, watcher: { x, z: zAt(x, -2.5), yaw: -Math.PI / 2, speedX: 0, speedZ: 0, range: 70 }, random: createRandom(seed), isFrozen: false }
      const crossing = crossView(scene, WALKERS[kind])
      if (!crossing) continue
      const way = onGround(scene, WALKERS[kind], [...crossing.come.toReversed(), ...crossing.go.slice(1)]).map(({ at }) => at)
      // Over a metre and a half: the way is made of short pieces.
      for (let n = 4; n < way.length - 4; n++) {
        places++
        if (Math.abs(turnBetween(toward(way[n - 4]!, way[n]!), toward(way[n]!, way[n + 4]!))) > 0.9) corners++
      }
    }
    expect(places).toBeGreaterThan(5000)
    expect(corners / places).toBeLessThan(0.01)
  })

  it('nobody walks through the wall of roots of a fallen tree', () => {
    for (const { foot: [x, z], crown, radius } of Object.values(UPROOTED)) {
      const along = Math.atan2(crown[1] - z, crown[0] - x)
      for (const aside of [-0.8, -0.4, 0, 0.4, 0.8]) {
        const at = { x: x - Math.sin(along) * aside * radius, z: z + Math.cos(along) * aside * radius }
        expect(forest.isFree(at.x, at.z, 0.1), `${x.toFixed(0)}, ${aside}`).toBe(false)
      }
    }
  })
})

describe('ways to get away', () => {
  const flee = (scene: Scene, kind: Runner = 'roeDeer', facing = 0): readonly Leg[] => runAway(scene, kind, HERE, facing, true)!

  it('begin where it looks at the moment, and lead away in a bend', () => {
    // It stands across the view.
    const [first] = movesOf(flee(sceneWith([]), 'roeDeer', Math.PI / 2))
    const way = placesOf(first!)
    expect(Math.abs(turnBetween(headings(way)[0]!, Math.PI / 2))).toBeLessThan(0.7)
    expect(Math.max(...turns(way))).toBeLessThan(0.5)
    const { watcher } = sceneWith([])
    expect(levelDistance(way.at(-1)!, watcher)).toBeGreaterThan(levelDistance(HERE, watcher) + 10)
  })

  it('even who looks at the one who comes does not turn on the spot', () => {
    const way = placesOf(movesOf(flee(sceneWith([]), 'fox', Math.PI))[0]!)
    expect(Math.max(...turns(way))).toBeLessThan(0.8)
    expect(way.at(-1)!.x).toBeGreaterThan(HERE.x + 5)
  })

  it('go slantwise up a steep hill, or around it, and not straight up', () => {
    const height = (x: number): number => 0.6 * Math.min(25, Math.max(0, x - HERE.x - 3))
    for (let seed = 1; seed < 8; seed++) {
      const way = wayOf(flee(sceneWith([], height, seed)))
      const steepest = way.slice(1).map((b, n) => Math.abs(height(b.x) - height(way[n]!.x)) / Math.max(0.05, levelDistance(b, way[n]!)))
      // Only the step onto the slope is steeper.
      expect(steepest.filter((rise) => rise > 0.5).length / steepest.length).toBeLessThan(0.03)
      expect(levelDistance(way.at(-1)!, sceneWith([]).watcher)).toBeGreaterThan(26)
    }
  })

  it('lead to where nobody sees them any more, if there is such a place', () => {
    // A long ridge on the left, and an open meadow everywhere else.
    const ridge = (_: number, z: number): number => 2.2 * Math.exp(-(((z - HERE.z + 6) / 4) ** 2))
    let hidden = 0
    for (let seed = 1; seed < 11; seed++) if (wayOf(flee(sceneWith([], ridge, seed))).some(({ z }) => z < HERE.z - 9.5)) hidden++
    expect(hidden).toBeGreaterThan(7)
  })

  it('who is out of danger stops, looks back, and trots on', () => {
    for (const kind of ['roeDeer', 'fox', 'wildBoar'] as const) {
      const legs = flee(sceneWith([]), kind)
      const back = legs.findIndex((leg) => leg.type === 'stay' && leg.rest === 'watch')
      expect(back, kind).toBeGreaterThan(0)
      const before = movesOf(legs.slice(0, back))
      expect(before[0]!.gait).toBe('run')
      expect(before.reduce((sum, leg) => sum + lengthOf(leg), 0), kind).toBeGreaterThan(12)
      const after = movesOf(legs.slice(back))
      expect(after.length).toBeGreaterThan(0)
      expect(after.every(({ speed }) => speed < WALKERS[kind].flight[1])).toBe(true)
    }
  })

  it('a hare jinks to both sides, and still gets away', () => {
    const way = wayOf(flee(sceneWith([]), 'hare')).filter(({ x }) => x < HERE.x + 18)
    const sides = headings(way).filter((heading) => Math.abs(heading) > 0.2).map(Math.sign)
    expect(sides.filter((side, n) => n > 0 && side !== sides[n - 1]).length).toBeGreaterThan(0)
    expect(way.at(-1)!.x).toBeGreaterThan(HERE.x + 12)
  })

  it('in the real forest they are fast nearly everywhere: no bend is so sharp that it stops them', () => {
    let [metres, slow] = [0, 0]
    for (let seed = 1; seed < 50; seed++) for (const kind of ['roeDeer', 'fox', 'wildBoar'] as const) {
      const x = 20 + seed * 11
      const from = { x, z: zAt(x, 6 + (seed % 5)) }
      const watcher = { x: x - 12, z: zAt(x - 12, -2), yaw: -Math.PI / 2, speedX: 2, speedZ: 0, range: 70 }
      if (!forest.isFree(from.x, from.z, WALKERS[kind].room)) continue
      const [first] = movesOf(runAway({ habitat: forest, watcher, random: createRandom(seed), isFrozen: false }, kind, from, 0, true) ?? [])
      if (!first?.limits) continue
      first.lengths.forEach((length, n) => {
        if (n === 0 || length < 3) return
        const piece = length - first.lengths[n - 1]!
        metres += piece
        if (first.limits![n]! < first.speed * 0.6) slow += piece
      })
    }
    expect(metres).toBeGreaterThan(1200)
    expect(slow / metres).toBeLessThan(0.12)
  })

  it('it is short work to find one', () => {
    let looks = 0
    const counting = Object.create(forest, { isFree: { value: (x: number, z: number, room: number) => { looks++; return forest.isFree(x, z, room) } } }) as Habitat
    const counts = Array.from({ length: 60 }, (_, n) => {
      looks = 0
      const x = 20 + n * 9
      runAway({ habitat: counting, watcher: { x: x - 10, z: zAt(x - 10, -2), yaw: -Math.PI / 2, speedX: 2, speedZ: 0, range: 70 }, random: createRandom(n), isFrozen: false }, 'roeDeer', { x, z: zAt(x, 6) }, 0, true)
      return looks
    })
    expect(Math.max(...counts)).toBeLessThan(2500)
  })

  it('who only goes home does not run', () => {
    const legs = runAway(sceneWith([]), 'roeDeer', HERE, 0, false)!
    expect(movesOf(legs).every(({ gait }) => gait !== 'run')).toBe(true)
    expect(secondsOf(legs)).toBeGreaterThan(5)
  })
})
