import { describe, expect, it } from 'vitest'
import { targetEnvironment, type EnvironmentState } from '../src/config/environment'
import { DEFAULT_SETTINGS, updateSettings, type Season, type Settings } from '../src/config/settings'
import type { Below } from '../src/sim/leafFall/fallingLeaves'
import { LeafFall } from '../src/sim/leafFall/leafFall'
import type { TreePlacement } from '../src/world/layout'
import { speciesIndex } from '../src/world/treeSkeleton'
import { TreeIndex } from '../src/world/woods'

const PICTURE = 1 / 60
const HERE = { x: 0, z: 0 }
const LEVEL: Below = { bedAt: () => 0, solidBelow: () => null, surfaceAt: () => null, velocityAt: () => ({ x: 0, z: 0 }) }

const tree = (id: number, species: string, x: number, z: number): TreePlacement =>
  ({ id, species: speciesIndex(species), shape: 0, x, y: 0, z, yaw: id, scale: 1, leanX: 0, leanZ: 0 })
/** A small wood on level ground: oaks and beeches with young trees below them. */
const WOOD: readonly TreePlacement[] = Array.from({ length: 81 }, (_, id) =>
  tree(id, ['oak', 'beech', 'sapling'][id % 3]!, (id % 9 - 4) * 5, (Math.floor(id / 9) - 4) * 5))

const look = (patch: Partial<Settings>): EnvironmentState => targetEnvironment(updateSettings(DEFAULT_SETTINGS, patch))
const season = (name: Season, patch: Partial<Settings> = {}) => look({ season: name, weather: 'overcast', ...patch })
const wood = (below: Partial<Below> = {}, most = 1500, trees = WOOD) => new LeafFall(new TreeIndex(trees), { ...LEVEL, ...below }, { most, share: 1 })
const watch = (fall: LeafFall, seconds: number, env: EnvironmentState) => {
  for (let t = 0; t < seconds; t += PICTURE) fall.update(PICTURE, HERE, env)
}
/** Leaves that let go in this time, on average for each second. */
const perSecond = (env: EnvironmentState, seconds = 60): number => {
  const fall = wood()
  fall.update(PICTURE, HERE, env)
  const before = fall.fallen
  watch(fall, seconds, env)
  return (fall.fallen - before) / seconds
}

const bootAt = (x: number) => [{ x, y: 0.01, z: 0, yaw: Math.PI / 2 }]
/** Sixty leaves in a row along x that have come to rest, without any tree. */
const row = (env: EnvironmentState): LeafFall => {
  const fall = wood({}, 500, [])
  fall.update(PICTURE, HERE, env)
  for (let n = 0; n < 60; n++) fall.leaves.letGo(n * 0.1 - 3, 0.05, 0)
  watch(fall, 2, env)
  expect(fall.leaves.lying).toBe(60)
  return fall
}

describe('leaves that let go', () => {
  it('are many in autumn, fewer when the trees are nearly bare, and hardly any in the other seasons', () => {
    const [spring, summer, autumn, late, winter] = (['spring', 'summer', 'autumn', 'lateAutumn', 'winter'] as const).map((name) => perSecond(season(name)))
    expect(autumn).toBeGreaterThan(3)
    expect(late).toBeGreaterThan(1)
    expect(late).toBeLessThan(autumn! * 0.6)
    for (const quiet of [spring, summer, winter]) expect(quiet).toBeLessThan(0.4)
    expect(summer).toBeGreaterThan(0)
  })

  it('are more in wind and in rain', () => {
    const still = perSecond(season('autumn', { wind: 0 }))
    expect(perSecond(season('autumn', { wind: 1 }))).toBeGreaterThan(still * 2)
    expect(perSecond(season('autumn', { wind: 0, weather: 'rain', intensity: 1 }))).toBeGreaterThan(still * 1.3)
  })

  it('come from the trees nearby: none where nothing grows', () => {
    const fall = wood({}, 500, [tree(0, 'oak', 80, 0)])
    watch(fall, 10, season('autumn'))
    expect(fall.leaves.count).toBe(0)
  })

  it('are those of oaks below every kind of oak, and never below a beech', () => {
    const OAK_LEAF = 7
    const kindsBelow = (species: string): readonly number[] => {
      const fall = wood({}, 500, [tree(0, species, 3, 0)])
      watch(fall, 20, season('autumn', { wind: 1 }))
      expect(fall.leaves.count).toBeGreaterThan(5)
      return Array.from({ length: fall.leaves.count }, (_, n) => fall.leaves.looks[n * 4]!)
    }
    for (const oak of ['oak', 'twinOak']) expect(new Set(kindsBelow(oak)), oak).toEqual(new Set([OAK_LEAF]))
    expect(kindsBelow('twinBeech')).not.toContain(OAK_LEAF)
  })

  it('are in the air already when the player arrives, here and after a jump to another place', () => {
    const far = 300
    const fall = wood({}, 1500, [...WOOD, ...WOOD.map((t) => ({ ...t, id: t.id + WOOD.length, x: t.x + far }))])
    fall.update(PICTURE, HERE, season('autumn'))
    expect(fall.leaves.inAir).toBeGreaterThan(20)
    fall.update(PICTURE, { x: far, z: 0 }, season('autumn'))
    expect(fall.leaves.inAir).toBeGreaterThan(20)
    for (const { x } of fall.leaves.all()) expect(Math.abs(x - far)).toBeLessThan(45)
  })

  it('are not swept up by a player who was put somewhere else', () => {
    const env = season('autumn', { wind: 0 })
    /** How many fly up when a boot goes from one place to another in one picture. */
    const swept = (from: number, to: number): number => {
      const fall = row(env)
      for (const x of [from, to]) fall.update(PICTURE, HERE, env, bootAt(x))
      return fall.leaves.inAir
    }
    expect(swept(-0.5, -0.42)).toBeGreaterThan(0)
    expect(swept(-5, 5)).toBe(0)
  })

  it('are thrown up by the boots of the others in a room as well', () => {
    const env = season('autumn', { wind: 0 })
    const fall = row(env)
    for (const x of [-0.5, -0.42]) fall.update(PICTURE, HERE, env, [], new Map([[2, { soles: bootAt(x) }]]))
    expect(fall.leaves.inAir).toBeGreaterThan(0)
  })

  it('stay where they are when somebody else comes with the number of a player who left', () => {
    const env = season('autumn', { wind: 0 })
    const fall = row(env)
    fall.update(PICTURE, HERE, env, [], new Map([[2, { soles: bootAt(-0.5) }]]))
    fall.update(PICTURE, HERE, env)
    fall.update(PICTURE, HERE, env, [], new Map([[2, { soles: bootAt(-0.42) }]]))
    expect(fall.leaves.inAir).toBe(0)
  })

  it('make rings on the water only where the player can see them come down', () => {
    let rings = 0
    const fall = new LeafFall(new TreeIndex(WOOD), { ...LEVEL, bedAt: () => -0.3, surfaceAt: () => 0 }, { most: 1500, share: 1 }, () => { rings++ })
    fall.update(PICTURE, HERE, season('autumn'))
    expect(fall.leaves.afloat).toBeGreaterThan(20)
    expect(rings).toBeLessThan(5)
    watch(fall, 10, season('autumn'))
    expect(rings).toBeGreaterThan(10)
  })

  it('are the same on every load', () => {
    const [one, two] = [wood(), wood()]
    for (const fall of [one, two]) watch(fall, 5, season('autumn'))
    expect(one.leaves.all()).toEqual(two.leaves.all())
  })

  it('rain down from a tree that somebody shakes, but hold on in summer', () => {
    const shaken = (name: Season): number => {
      const fall = wood({}, 1500, [tree(0, 'oak', 3, 0)])
      const env = season(name, { wind: 0 })
      watch(fall, 1, env)
      const before = fall.fallen
      fall.shake(tree(0, 'oak', 3, 0), 1, env)
      watch(fall, 3, env)
      return fall.fallen - before
    }
    expect(shaken('autumn')).toBeGreaterThan(30)
    expect(shaken('summer')).toBeLessThan(6)
  })

  it('never need more room than there is, and go on falling when it is used up', () => {
    const fall = wood({}, 120)
    watch(fall, 40, season('autumn', { wind: 1 }))
    expect(fall.leaves.count).toBeLessThanOrEqual(120)
    const before = fall.fallen
    watch(fall, 10, season('autumn', { wind: 1 }))
    expect(fall.fallen - before).toBeGreaterThan(20)
    // Those in the air do not take the room of all that lie there.
    expect(fall.leaves.lying).toBeGreaterThan(30)
  })
})
