import { describe, expect, it } from 'vitest'
import { createTracks, TRACKS, WALKS, type Print, type TrackKind, type Trail } from '../src/world/animalTracks'
import { createLayout } from '../src/world/layout'
import { mireAt, MIRES } from '../src/world/mires'
import { bedHeight, halfWidth, streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'
import { wallowAt } from '../src/world/wallow'

const of = (kind: TrackKind): readonly Trail[] => TRACKS.filter((trail) => trail.kind === kind)
const prints = TRACKS.flatMap((trail) => trail.prints)
const mireOf = ({ x }: Print) => MIRES.find((mire) => Math.abs(x - mire.x) < mire.half)
const inWallow = ({ x, z }: Print): boolean => wallowAt(x, z) > 0
/** How far a print is from where the bank begins, metres. */
const fromWater = ({ x, z }: Print): number => Math.abs(streamDistance(x, z)) - halfWidth(x)
const mean = (all: readonly number[]): number => all.reduce((sum, one) => sum + one, 0) / all.length

/**
 * The gait as a tracker measures it: from one foot to the next of the other side, and how far a print lies beside the line between
 * the prints before and after it. Where a print is missing, or the animal stood still, there is nothing to measure.
 */
const gaitOf = ({ kind, prints: all }: Trail) => all.slice(1, -1).flatMap((print, n) => {
  const [before, after] = [all[n]!, all[n + 2]!]
  const [dx, dz] = [after.x - before.x, after.z - before.z]
  const stride = Math.hypot(dx, dz)
  if (before.side !== after.side || before.side === print.side || stride > WALKS[kind].step * 2.6 || stride < WALKS[kind].step) return []
  return [{ step: stride / 2 / print.size, straddle: Math.abs((print.x - before.x) * dz - (print.z - before.z) * dx) / stride / print.size }]
})
const measured = (kind: TrackKind) => of(kind).flatMap(gaitOf)

describe('tracks of animals', () => {
  it('are the same on every load', () => {
    expect(createTracks()).toEqual(TRACKS)
    expect(prints.length).toBeGreaterThan(150)
  })

  it('lie in deep mud, beside the water and not in it', () => {
    for (const print of prints) {
      expect(mireAt(print.x, print.z)).toBeGreaterThan(0.2)
      const mire = mireOf(print)
      if (mire && !inWallow(print)) expect(terrainHeight(print.x, print.z)).toBeGreaterThan(bedHeight(print.x) + mire.level)
    }
  })

  it('are found at every place of deep mud, and are no carpet anywhere', () => {
    for (const mire of MIRES) {
      const here = prints.filter((print) => !inWallow(print) && Math.abs(print.x - mire.x) < mire.half)
      expect(here.length, `at ${mire.x} m`).toBeGreaterThan(6)
      expect(here.length / (mire.half * mire.reach * Math.PI / 2), `on a square metre at ${mire.x} m`).toBeLessThan(8)
    }
  })

  it('leave trunks, boulders and fallen wood alone', () => {
    const { trees, boulders, wood } = createLayout()
    for (const { x, z } of prints) {
      for (const tree of trees) if (Math.abs(tree.x - x) < 2) expect(Math.hypot(tree.x - x, tree.z - z)).toBeGreaterThan(SPECIES[tree.species]!.radius * tree.scale * 1.2 + 0.05)
      for (const stone of boulders) if (Math.abs(stone.x - x) < 2) expect(Math.hypot(stone.x - x, stone.z - z)).toBeGreaterThan(stone.scale * 0.11)
      for (const { nodes } of wood) for (const node of nodes) if (Math.abs(node.x - x) < 2) expect(Math.hypot(node.x - x, node.z - z)).toBeGreaterThan(node.r)
    }
  })

  it('are fresh or old, but never so old that nobody could tell whose they are', () => {
    const ages = TRACKS.map(({ prints: all }) => all[0]!.age)
    expect(Math.min(...ages)).toBeLessThan(0.15)
    expect(Math.max(...ages)).toBeGreaterThan(0.5)
    expect(Math.max(...ages)).toBeLessThan(0.8)
  })

  it('alternate: left, right, left', () => {
    for (const { kind, prints: all } of TRACKS) for (const [n, print] of all.slice(1).entries()) {
      const before = all[n]!
      if (Math.hypot(print.x - before.x, print.z - before.z) < WALKS[kind].step * 1.4) expect(print.side).not.toBe(before.side)
    }
  })

  it('point the way that the animal went', () => {
    for (const { kind, prints: all } of TRACKS) for (const [n, { x, z, yaw, side }] of all.slice(0, -2).entries()) {
      const next = all[n + 2]!
      const stride = Math.hypot(next.x - x, next.z - z)
      if (next.side !== side || stride > WALKS[kind].step * 2.4) continue
      expect((-Math.sin(yaw) * (next.x - x) - Math.cos(yaw) * (next.z - z)) / stride).toBeGreaterThan(0.65)
    }
  })
})

describe('roe deer', () => {
  it('take short steps with their feet a hand apart', () => {
    const gait = measured('deer')
    expect(gait.length).toBeGreaterThan(20)
    expect(mean(gait.map(({ step }) => step))).toBeGreaterThan(0.3)
    expect(mean(gait.map(({ step }) => step))).toBeLessThan(0.45)
    expect(mean(gait.map(({ straddle }) => straddle))).toBeGreaterThan(0.08)
    expect(mean(gait.map(({ straddle }) => straddle))).toBeLessThan(0.15)
  })

  it('come to the water, stand there with their feet side by side to drink, and go away from there', () => {
    const [down, away] = [0, 1].map((leaving) => of('deer').filter((_, n) => n % 2 === leaving))
    expect(down!.length).toBeGreaterThan(5)
    for (const [n, { prints: all }] of down!.entries()) {
      const [one, other] = [all.at(-2)!, all.at(-1)!]
      const toWater = Math.sign(zAt(one.x, 0) - one.z)
      expect(Math.hypot(one.x - other.x, one.z - other.z)).toBeLessThan(0.15)
      expect(-Math.cos(one.yaw) * toWater).toBeGreaterThan(0.5)
      // The neck reaches over what is left.
      expect(terrainHeight(other.x, other.z) - bedHeight(other.x) - mireOf(other)!.level).toBeLessThan(0.07)
      const [first, last] = [away![n]!.prints[0]!, away![n]!.prints.at(-1)!]
      expect(Math.hypot(first.x - one.x, first.z - one.z)).toBeLessThan(1)
      expect(Math.hypot(last.x - one.x, last.z - one.z)).toBeGreaterThan(Math.hypot(first.x - one.x, first.z - one.z) + 0.5)
    }
  })
})

describe('wild boar', () => {
  it('go with their feet wide apart', () => {
    const gait = measured('boar')
    expect(gait.length).toBeGreaterThan(20)
    expect(mean(gait.map(({ step }) => step))).toBeGreaterThan(0.33)
    expect(mean(gait.map(({ step }) => step))).toBeLessThan(0.5)
    expect(mean(gait.map(({ straddle }) => straddle))).toBeGreaterThan(0.14)
    expect(mean(gait.map(({ straddle }) => straddle))).toBeLessThan(0.21)
  })

  it('come in families: large and small prints', () => {
    const sizes = of('boar').map(({ prints: all }) => mean(all.map(({ size }) => size)))
    expect(Math.max(...sizes)).toBeGreaterThan(0.95)
    expect(Math.min(...sizes)).toBeLessThan(0.75)
  })
})

describe('foxes', () => {
  it('set one foot before the other, nearly in one line', () => {
    const gait = measured('fox')
    expect(gait.length).toBeGreaterThan(20)
    expect(mean(gait.map(({ step }) => step))).toBeGreaterThan(0.28)
    expect(mean(gait.map(({ step }) => step))).toBeLessThan(0.4)
    expect(mean(gait.map(({ straddle }) => straddle))).toBeLessThan(0.05)
  })

  it('follow the edge of the water', () => {
    for (const { prints: all } of of('fox')) {
      expect(Math.abs(all[0]!.x - all.at(-1)!.x)).toBeGreaterThan(2)
      const distances = all.map(fromWater)
      expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(0.8)
    }
  })
})
