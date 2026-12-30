import { describe, expect, it } from 'vitest'
import { smoothstep } from '../src/core/math'
import type { WaterField } from '../src/physics/buoyancy'
import type { Sole } from '../src/player/soles'
import { LeafLitter, type LitterPlace, type LooseLeaf } from '../src/sim/litter/leafLitter'
import { Ground } from '../src/world/ground'
import { litterDepth } from '../src/world/litter'
import { halfWidth, streamDistance, zAt } from '../src/world/stream'

const DRY: WaterField = { surfaceAt: () => null, velocityAt: () => ({ x: 0, z: 0 }) }
const LEVEL: LitterPlace['ground'] = { minX: 0, minZ: 0, cell: 0.1, nearHeight: () => 0, changeAt: () => 0, onChange: () => () => {} }
const DEPTH = 0.08
const AUTUMN = { wetness: 0.2, wind: 0, snowCover: 0, fallenLeaves: 1 }
const PLAN = { perMetre: 400, reach: 4, size: 1 }
const PICTURE = 1 / 60

/** Water 25 cm deep that begins at z = -0.7 and flows toward +x, m/s. No leaves lie in it. */
const pond = (flow: number): Partial<LitterPlace> => ({
  water: { surfaceAt: (_, z) => (z < -0.7 ? 0 : null), velocityAt: () => ({ x: flow, z: 0 }) },
  ground: { ...LEVEL, nearHeight: (_, z) => (z < -0.7 ? -0.25 : 0) }, depthAt: (_, z) => (z < -0.7 ? 0 : DEPTH),
})

/** Level ground with leaves of the same depth everywhere, and somebody at 0, 0. */
const carpet = (place: Partial<LitterPlace> = {}, plan = PLAN) => {
  const litter = new LeafLitter({ ground: LEVEL, water: DRY, depthAt: () => DEPTH, ...place }, plan)
  litter.follow(0, 0)
  return litter
}
const AWAY: Sole = { x: 3, y: 1, z: 3, yaw: 0 }
/** Leads a boot along a way; `at` gives its place for 0..1. */
const lead = (litter: LeafLitter, seconds: number, at: (t: number) => Sole, env = AUTUMN, picture = PICTURE) => {
  const pictures = Math.round(seconds / picture)
  for (let n = 0; n <= pictures; n++) litter.update(picture, [at(n / pictures)], env)
}
const wait = (litter: LeafLitter, seconds: number, sole: Sole, env = AUTUMN) => lead(litter, seconds, () => sole, env)
/** A foot comes down from 20 cm above the ground. */
const treadAt = (x: number, z: number) => (t: number): Sole => ({ x, y: 0.2 * (1 - t), z, yaw: 0 })
/** A boot that swings through the leaves toward -z and up, the way a leg does it. */
const kickFrom = (x: number, z: number) => (t: number): Sole => {
  const stretch = Math.sin((t * Math.PI) / 2)
  return { x, y: 0.015 + 0.22 * stretch * stretch, z: z - 0.75 * stretch, yaw: 0 }
}
const KICK_SECONDS = 0.2

const within = (leaves: readonly LooseLeaf[], x: number, z: number, radius: number) => leaves.filter((leaf) => Math.hypot(leaf.x - x, leaf.z - z) < radius)
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length
/** How far every leaf is from where it lay before. Both lists are in the same order. */
const ways = (before: readonly LooseLeaf[], after: readonly LooseLeaf[]) => before.map((leaf, n) => Math.hypot(after[n]!.x - leaf.x, after[n]!.z - leaf.z))
const all = (litter: LeafLitter) => litter.leavesNear(0, 0, 50)

describe('fallen leaves around the player', () => {
  it('lie on the ground, up to the height that they have at this place', () => {
    const leaves = all(carpet())
    expect(leaves.length).toBeGreaterThan(Math.PI * 4 * 4 * 200)
    for (const { y, lift, isResting } of leaves) {
      expect(isResting).toBe(true)
      expect(y).toBeCloseTo(lift, 5)
      expect(lift).toBeGreaterThan(0)
      expect(lift).toBeLessThan(DEPTH + 0.02)
    }
    expect(Math.max(...leaves.map(({ lift }) => lift))).toBeGreaterThan(DEPTH * 0.9)
  })

  it('are more where they lie deeper', () => {
    const litter = carpet({ depthAt: (x) => (x < 0 ? 0.02 : 0.12) })
    const [thin, deep] = [within(all(litter), -1.5, 0, 0.8), within(all(litter), 1.5, 0, 0.8)]
    expect(deep.length).toBeGreaterThan(thin.length * 4)
  })

  it('are fewer in summer: the highest of each pile are missing', () => {
    const litter = carpet()
    const before = all(litter)
    wait(litter, PICTURE, AWAY, { ...AUTUMN, fallenLeaves: 0.4 })
    const summer = all(litter)
    expect(summer.length / before.length).toBeCloseTo(0.4, 1)
    expect(Math.max(...summer.map(({ lift }) => lift))).toBeLessThan(DEPTH * 0.75)
    expect(litter.loftAt(0.1, 0.1)).toBeLessThan(DEPTH * 0.75)
    wait(litter, PICTURE, AWAY)
    expect(all(litter)).toEqual(before)
  })

  it('are the same on every load', () => expect(all(carpet())).toEqual(all(carpet())))

  it('lie on the real ground, but not in the stream and not where somebody dug', () => {
    const ground = new Ground({ minX: 54, maxX: 70 })
    const at = { x: 62, z: zAt(62, -4) }
    ground.dig(at.x, at.z)
    const litter = new LeafLitter({ ground, water: DRY, depthAt: litterDepth }, PLAN)
    litter.follow(at.x, at.z)
    const leaves = litter.leavesNear(at.x, at.z, 4)
    expect(leaves.length).toBeGreaterThan(3000)
    for (const { x, y, z, lift } of leaves) {
      expect(y - ground.heightAt(x, z)).toBeCloseTo(lift, 1)
      // The depth is asked for every half metre, so single ones lie a little further down the bank.
      expect(Math.abs(streamDistance(x, z))).toBeGreaterThan(halfWidth(x) - 0.5)
    }
    expect(within(leaves, at.x, at.z, 0.2)).toHaveLength(0)
  })

  it('do not hang on a wall of rock, though they lie at its foot and stay on a bank', () => {
    const slope = (steep: number) => carpet({ ground: { ...LEVEL, nearHeight: (x) => Math.max(0, x - 0.5) * steep } })
    const [wall, bank] = [slope(4), slope(1)]
    expect(all(wall).filter(({ x }) => x > 0.51)).toEqual([])
    expect(within(all(wall), 0, 0, 0.45).length).toBeGreaterThan(100)
    expect(all(bank).filter(({ x }) => x > 0.51).length).toBeGreaterThan(1000)
  })

  it('do not lie where water flows', () => {
    const leaves = all(carpet({ water: { surfaceAt: (_, z) => (z < -0.7 ? 0.1 : null), velocityAt: () => ({ x: 0.2, z: 0 }) } }))
    expect(leaves.length).toBeGreaterThan(5000)
    expect(Math.min(...leaves.map(({ z }) => z))).toBeGreaterThan(-0.701)
  })

  it('come along with the player, and stay as they were left behind', () => {
    const litter = carpet()
    lead(litter, KICK_SECONDS, kickFrom(0, 0))
    wait(litter, 5, AWAY)
    const kicked = litter.leavesNear(0, -0.6, 1.5)
    litter.follow(40, 0)
    expect(litter.leavesNear(0, 0, 3)).toHaveLength(0)
    expect(litter.leavesNear(40, 0, 1).length).toBeGreaterThan(500)
    litter.follow(0, 0)
    expect(litter.leavesNear(0, -0.6, 1.5)).toEqual(kicked)
  })

  it('lie down at once when the player leaves while they are still in the air', () => {
    const litter = carpet()
    const { length } = all(litter)
    lead(litter, KICK_SECONDS, kickFrom(0, 0))
    expect(litter.flying).toBeGreaterThan(30)
    litter.follow(40, 0)
    expect(litter.flying).toBe(0)
    litter.follow(0, 0)
    const after = all(litter)
    expect(after).toHaveLength(length)
    for (const { y, lift, isResting } of after) {
      expect(isResting).toBe(true)
      expect(y).toBeCloseTo(lift, 5)
      expect(lift).toBeLessThan(0.3)
    }
  })

  it('are new again where somebody walked very long ago', () => {
    const litter = carpet({}, { perMetre: 30, reach: 1.5, size: 1 })
    const [untouched, there] = [litter.leavesNear(0, 0, 1), () => litter.leavesNear(0, 0, 1)]
    const drag = (x: number) => lead(litter, 0.1, (t) => ({ x: x + 0.5 * t, y: 0.01, z: 0, yaw: -Math.PI / 2 }))
    drag(0)
    const swept = there()
    expect(swept).not.toEqual(untouched)
    const walk = (metres: number) => {
      for (let x = 2; x < metres; x += 2) {
        litter.follow(x, 0)
        litter.follow(x + 100, 0)
        litter.follow(x, 0)
        drag(x)
      }
      litter.follow(0, 0)
    }
    walk(100)
    expect(there().map(({ x }) => x)).not.toEqual(untouched.map(({ x }) => x))
    walk(600)
    expect(there()).toEqual(untouched)
  })

  it('come a few at a time while somebody walks', () => {
    const litter = carpet()
    const before = litter.tileCount
    litter.follow(1.2, 0)
    expect(Math.abs(litter.tileCount - before)).toBeLessThan(8)
    for (let n = 0; n < 40; n++) litter.follow(1.2, 0)
    expect(litter.leavesNear(4.4, 0, 0.5).length).toBeGreaterThan(100)
  })
})

describe('a boot in the leaves', () => {
  it('presses flat what is below it, and pushes aside what is around it', () => {
    const litter = carpet()
    const before = all(litter)
    lead(litter, 0.2, treadAt(0, 0))
    wait(litter, 2.5, { x: 0, y: 0, z: 0, yaw: 0 })
    const after = all(litter)
    // Under the sole, which is 30 cm long and 11 cm wide.
    const under = after.filter(({ x, z }) => Math.abs(x) < 0.035 && Math.abs(z) < 0.1)
    expect(under.length).toBeGreaterThan(3)
    for (const { lift } of under) expect(lift).toBeLessThan(0.02)
    const moved = before.map((leaf, n) => ({ leaf, to: after[n]! })).filter(({ leaf, to }) => Math.hypot(to.x - leaf.x, to.z - leaf.z) > 0.02)
    expect(moved.length).toBeGreaterThan(15)
    // Away from the boot: on average the leaves lie further from it than before.
    const further = moved.map(({ leaf, to }) => Math.hypot(to.x, to.z) - Math.hypot(leaf.x, leaf.z))
    expect(mean(further)).toBeGreaterThan(0.03)
    for (const { leaf } of moved) expect(Math.hypot(leaf.x, leaf.z)).toBeLessThan(0.4)
  })

  it('moves nothing while it stands still or passes above the leaves', () => {
    const litter = carpet()
    wait(litter, 0.3, { x: 0, y: 0, z: 0, yaw: 0 })
    const before = all(litter)
    wait(litter, 1, { x: 0, y: 0, z: 0, yaw: 0 })
    expect(all(litter)).toEqual(before)
    const other = carpet()
    const untouched = all(other)
    lead(other, 0.4, (t) => ({ x: 0, y: 0.25, z: 1 - 2 * t, yaw: 0 }))
    expect(all(other)).toEqual(untouched)
  })

  it('lets every leaf come to rest again on top of the others, and loses none', () => {
    const litter = carpet()
    const { length } = all(litter)
    lead(litter, KICK_SECONDS, kickFrom(0, 0))
    expect(litter.flying).toBeGreaterThan(30)
    wait(litter, 6, AWAY)
    expect(litter.flying).toBe(0)
    const after = all(litter)
    expect(after).toHaveLength(length)
    for (const { y, lift, isResting } of after) {
      expect(isResting).toBe(true)
      expect(y).toBeCloseTo(lift, 5)
      expect(lift).toBeGreaterThan(0)
      expect(lift).toBeLessThan(0.3)
    }
  })

  it('that kicks throws leaves up and ahead', () => {
    const litter = carpet()
    const before = all(litter)
    lead(litter, KICK_SECONDS, kickFrom(0, 0))
    let highest = 0
    for (let n = 0; n < 60; n++) {
      wait(litter, PICTURE, AWAY)
      highest = Math.max(highest, ...litter.leavesNear(0, 0, 4).map(({ y }) => y))
    }
    expect(highest).toBeGreaterThan(0.45)
    expect(highest).toBeLessThan(1.8)
    wait(litter, 5, AWAY)
    const after = all(litter)
    const thrown = before.map((leaf, n) => ({ leaf, to: after[n]! })).filter(({ leaf, to }) => Math.hypot(to.x - leaf.x, to.z - leaf.z) > 0.15)
    expect(thrown.length).toBeGreaterThan(40)
    expect(mean(thrown.map(({ leaf, to }) => leaf.z - to.z))).toBeGreaterThan(0.35)
    expect(Math.max(...thrown.map(({ leaf, to }) => leaf.z - to.z))).toBeGreaterThan(0.9)
    // The place itself is nearly bare now.
    const bare = (leaves: readonly LooseLeaf[]) => within(leaves, 0, -0.35, 0.12).filter(({ lift }) => lift > 0.03).length
    expect(bare(after)).toBeLessThan(bare(before) * 0.45)
  })

  it('that kicks them against a wall of rock lets none lie on it: they fall down at its foot', () => {
    const foot = -0.8
    const litter = carpet({ ground: { ...LEVEL, nearHeight: (_, z) => Math.max(0, foot - z) * 4 } })
    const before = all(litter)
    let last = before
    let most = 0
    const steps = Math.round(KICK_SECONDS / PICTURE)
    // On a heap some slip from side to side for up to five seconds.
    for (let n = 0; n <= steps + 400; n++) {
      litter.update(PICTURE, [n <= steps ? kickFrom(0, 0)(n / steps) : AWAY], AUTUMN)
      const now = all(litter)
      if (n > steps) most = Math.max(most, ...now.map((leaf, k) => leaf.y - last[k]!.y))
      last = now
    }
    expect(last.length).toBe(before.length)
    expect(ways(before, last).filter((way) => way > 0.3).length).toBeGreaterThan(20)
    expect(last.every(({ isResting }) => isResting)).toBe(true)
    // The ground below none of them is much higher than a hand is wide, and none was lifted up the wall at once.
    expect(Math.max(...last.map(({ y, lift }) => y - lift))).toBeLessThan(0.12)
    expect(most).toBeLessThan(0.08)
  })

  it('throws them further the faster it is', () => {
    const farthest = (seconds: number) => {
      const litter = carpet()
      const before = all(litter)
      lead(litter, seconds, (t) => ({ x: 0, y: 0.02, z: 0.4 - 0.8 * t, yaw: 0 }))
      wait(litter, 6, AWAY)
      return mean([...ways(before, all(litter))].sort((a, b) => b - a).slice(0, 25))
    }
    const [slow, fast] = [farthest(1.2), farthest(0.18)]
    expect(fast).toBeGreaterThan(slow * 1.5)
  })

  it('throws wet leaves less far than dry ones, and none that lie under snow', () => {
    const farthest = (env: typeof AUTUMN) => {
      const litter = carpet()
      const before = all(litter)
      lead(litter, KICK_SECONDS, kickFrom(0, 0), env)
      wait(litter, 6, AWAY, env)
      return mean([...ways(before, all(litter))].sort((a, b) => b - a).slice(0, 60))
    }
    expect(farthest({ ...AUTUMN, wetness: 1 })).toBeLessThan(farthest({ ...AUTUMN, wetness: 0 }) * 0.8)
    expect(farthest({ ...AUTUMN, snowCover: 0.7 })).toBe(0)
  })

  it('does the same on a slow computer as on a fast one', () => {
    const moved = (picture: number) => {
      const litter = carpet()
      const before = all(litter)
      const swing = (t: number): Sole => ({ x: 0, y: 0.09 * Math.sin(Math.PI * t), z: 0.7 - 1.4 * smoothstep(0, 1, t), yaw: 0 })
      lead(litter, 0.4, swing, AUTUMN, picture)
      wait(litter, 5, AWAY)
      return ways(before, all(litter)).filter((way) => way > 0.05).length
    }
    const [slow, usual, fast] = [moved(1 / 20), moved(1 / 60), moved(1 / 144)]
    for (const count of [slow, fast]) {
      expect(count).toBeGreaterThan(usual * 0.6)
      expect(count).toBeLessThan(usual * 1.6)
    }
  })

  it('high above the leaves changes nothing in them, not even their light', () => {
    const litter = carpet({ water: { surfaceAt: (_, z) => (z < -2 ? 0.02 : null), velocityAt: () => ({ x: 0, z: 0 }) } })
    // Something moves all the time: a leaf that floats on the pond.
    lead(litter, KICK_SECONDS, kickFrom(0, -1.4))
    wait(litter, 6, AWAY)
    expect(litter.flying).toBeGreaterThan(0)
    const light = () => litter.tiles.map(({ spots, count }) => Array.from({ length: count }, (_, n) => spots[n * 4 + 3]!))
    const before = light()
    lead(litter, 0.4, (t) => ({ x: 0.5, y: 1.2, z: 1.5 - 2 * t, yaw: 0 }))
    expect(light()).toEqual(before)
  })

  it('that appears somewhere else sweeps nothing on its way', () => {
    const litter = carpet()
    wait(litter, 0.1, { x: 0, y: 0, z: 1.5, yaw: 0 })
    const before = all(litter)
    wait(litter, 0.1, { x: 0, y: 0, z: -1.5, yaw: 0 })
    const after = all(litter)
    expect(litter.flying).toBe(0)
    const moved = before.filter((leaf, n) => leaf.lift !== after[n]!.lift)
    expect(moved.length).toBeGreaterThan(0)
    for (const { x, z } of moved) expect(Math.hypot(x, z + 1.5)).toBeLessThan(0.25)
  })
})

describe('leaves that were moved', () => {
  it('make a heap where they are kicked together, which does not grow into a tower', () => {
    const litter = carpet()
    for (let n = 0; n < 24; n++) {
      const angle = (n / 24) * Math.PI * 2
      // From all sides toward the middle.
      lead(litter, 0.25, (t) => {
        const r = 1.5 - 1.1 * t
        return { x: Math.cos(angle) * r, y: 0.02, z: Math.sin(angle) * r, yaw: angle + Math.PI / 2 }
      })
      wait(litter, 1.5, AWAY)
    }
    wait(litter, 4, AWAY)
    const middle = Array.from({ length: 9 }, (_, n) => litter.loftAt(-0.3 + (n % 3) * 0.2, -0.3 + Math.floor(n / 3) * 0.2))
    expect(mean(middle)).toBeGreaterThan(DEPTH * 2)
    // Leaves slide down where it is steeper than about 45 degrees.
    let steepest = 0
    for (let x = -1.9; x < 1.6; x += 0.2) for (let z = -1.9; z < 1.6; z += 0.2) {
      const here = litter.loftAt(x, z)
      steepest = Math.max(steepest, Math.abs(litter.loftAt(x + 0.2, z) - here) / 0.2, Math.abs(litter.loftAt(x, z + 0.2) - here) / 0.2)
    }
    expect(steepest).toBeLessThan(1.1)
    const around = Array.from({ length: 24 }, (_, n) => litter.loftAt(Math.cos((n / 12) * Math.PI) * 1.35, Math.sin((n / 12) * Math.PI) * 1.35))
    expect(mean(around)).toBeLessThan(DEPTH * 0.7)
  })

  it('float away when they come down in the stream', () => {
    const stream: WaterField = { surfaceAt: (_, z) => (z < -0.7 ? -0.02 : null), velocityAt: () => ({ x: 0.4, z: 0 }) }
    const litter = carpet({
      water: stream, ground: { ...LEVEL, nearHeight: (_, z) => (z < -0.7 ? -0.12 : 0) }, depthAt: (_, z) => (z < -0.7 ? 0 : DEPTH),
    })
    lead(litter, KICK_SECONDS, kickFrom(0, 0))
    wait(litter, 2.5, AWAY)
    const afloat = () => all(litter).filter(({ z, y }) => z < -0.75 && y > -0.05)
    const before = afloat()
    expect(before.length).toBeGreaterThan(5)
    wait(litter, 1, AWAY)
    expect(mean(afloat().map(({ x }) => x))).toBeGreaterThan(mean(before.map(({ x }) => x)) + 0.25)
    for (const { y } of afloat()) expect(y).toBeCloseTo(-0.02, 1)
    // They get heavy with water, and sink.
    const drowned = afloat().length
    const { length } = all(litter)
    wait(litter, 75, AWAY)
    expect(afloat()).toHaveLength(0)
    expect(litter.flying).toBe(0)
    expect(all(litter).length).toBeLessThanOrEqual(length - drowned)
  })

  it('float on when a boot comes down on them', () => {
    const litter = carpet(pond(0))
    lead(litter, KICK_SECONDS, kickFrom(0, 0))
    wait(litter, 5, AWAY)
    // A few lay on the still water before.
    const afloat = all(litter).filter(({ z, y, isResting }) => z < -0.75 && y > -0.05 && !isResting)
    expect(afloat.length).toBeGreaterThan(5)
    const { flying } = litter
    const { x, z } = afloat[0]!
    // Slowly down to the bed of the pond, right where one of them floats.
    lead(litter, 1.5, (t) => ({ x, y: 0.1 - 0.35 * t, z, yaw: 0 }))
    wait(litter, 0.5, { x, y: -0.25, z, yaw: 0 })
    expect(litter.flying).toBe(flying)
    wait(litter, 75, AWAY)
    expect(all(litter).filter((leaf) => leaf.z < -0.75 && leaf.y > -0.05 && !leaf.isResting)).toHaveLength(0)
  })

  it('are pushed by a boot that wades through them, high above the bed of the pond', () => {
    const litter = carpet(pond(0))
    lead(litter, KICK_SECONDS, kickFrom(0, 0))
    wait(litter, 5, AWAY)
    const { x, z } = all(litter).filter((leaf) => leaf.z < -0.9 && leaf.y > -0.05)[0]!
    const around = () => within(all(litter), x, z, 0.12).filter((leaf) => leaf.y > -0.05).length
    expect(around()).toBeGreaterThan(0)
    lead(litter, 0.3, (t) => ({ x: x - 0.4 + 0.8 * t, y: -0.1, z, yaw: -Math.PI / 2 }))
    expect(around()).toBe(0)
  })

  it('that have floated away and sunk keep no square in reach', () => {
    const litter = carpet(pond(0.2))
    lead(litter, KICK_SECONDS, kickFrom(0, 0))
    wait(litter, 20, AWAY)
    const widest = () => Math.max(...litter.tiles.map(({ spread }) => spread))
    expect(widest()).toBeGreaterThan(3)
    wait(litter, 60, AWAY)
    expect(litter.flying).toBe(0)
    // Squares are looked through when the player walks on.
    litter.follow(0.5, 0)
    expect(widest()).toBeLessThan(2)
  })

  it('lie on the bare ground in summer too, where all others have been kicked away', () => {
    const summer = { ...AUTUMN, fallenLeaves: 0.4 }
    const litter = carpet()
    wait(litter, PICTURE, AWAY, summer)
    const loft = () => mean([-0.5, -0.3, -0.1].map((z) => litter.loftAt(0.1, z)))
    expect(loft()).toBeGreaterThan(DEPTH * 0.25)
    for (let n = 0; n < 6; n++) {
      for (const x of [-0.1, 0.1, 0.3]) lead(litter, KICK_SECONDS, kickFrom(x, 0.1), summer)
      wait(litter, 2, AWAY, summer)
    }
    // A few have fallen back.
    expect(loft()).toBeLessThan(DEPTH * 0.1)
  })

  it('count where they lie, also after the player was away', () => {
    const litter = carpet()
    // The boot stays on its side of the border between two squares, which is at z = 0. Leaves fly over it.
    for (const x of [0.7, 0.9, 1.1]) lead(litter, KICK_SECONDS, kickFrom(x, 1.15))
    wait(litter, 5, AWAY)
    const perLeaf = 0.1 / PLAN.perMetre / 0.2 ** 2
    /** How many leaves the height of each heap stands for. */
    const counted = () => Array.from({ length: 200 }, (_, n) => Math.round(litter.loftAt(0.1 + (n % 10) * 0.2, -1.9 + Math.floor(n / 10) * 0.2) / perLeaf))
    /** The same, from the leaves themselves. */
    const lying = () => {
      const cells = new Array<number>(200).fill(0)
      for (const { x, z } of litter.leavesNear(1, 0, 3)) if (x >= 0 && x < 2 && z >= -2 && z < 2) cells[Math.floor((z + 2) / 0.2) * 10 + Math.floor(x / 0.2)]!++
      return cells
    }
    expect(counted()).toEqual(lying())
    // First one square goes out of reach and comes back, then the other, then both.
    for (const z of [2, 4, 6, 8, 6, 4, 2, 0, -2, -4, -6, -8, -6, -4, -2, 0]) for (let n = 0; n < 20; n++) litter.follow(1, z)
    expect(counted()).toEqual(lying())
    litter.follow(40, 0)
    litter.follow(0, 0)
    expect(counted()).toEqual(lying())
    // The season changes little by little, and squares come and go meanwhile.
    for (let share = 1; share > 0.61; share -= 0.003) {
      wait(litter, 0, AWAY, { ...AUTUMN, fallenLeaves: share })
      litter.follow(1, 4 * Math.sin(share * 60))
    }
    litter.follow(1, 0)
    for (let n = 0; n < 20; n++) litter.follow(1, 0)
    expect(counted()).toEqual(lying())
  })

  it('are gone where the shovel takes the ground away, and only there', () => {
    const ground = new Ground({ minX: 54, maxX: 70 })
    const at = { x: 62, z: zAt(62, -4) }
    const litter = new LeafLitter({ ground, water: DRY, depthAt: () => DEPTH }, PLAN)
    litter.follow(at.x, at.z)
    const before = litter.leavesNear(at.x, at.z, 3).length
    ground.dig(at.x, at.z)
    expect(litter.leavesNear(at.x, at.z, 0.2)).toHaveLength(0)
    expect(litter.leavesNear(at.x, at.z, 3).length).toBeGreaterThan(before * 0.9)
    litter.dispose()
    ground.dig(at.x + 1.5, at.z)
    expect(litter.leavesNear(at.x + 1.5, at.z, 0.15).length).toBeGreaterThan(0)
  })
})
