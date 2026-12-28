import { lerp, vec3, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { FallenWood } from '../layout'
import type { Frame, Place } from '../site'
import { zAt } from '../stream'
import { terrainHeight } from '../terrain'
import type { BranchNode } from '../treeSkeleton'
import { PLACED_SMALL, UPROOTED } from '../uprooted'
import { scarpEdge } from './ground'
import { SCARP } from './places'
import { rootPlate } from './rootPlate'
import type { Scene } from './scene'
import { cutOf, lying, stump, wood } from './timber'

/** Here places are given as in the tables of the stream: x, and the distance from its middle. */
const WORLD_AXES: Frame = { x: 0, z: 0, yaw: 0 }
const by = (x: number, distance: number): Place => [x, zAt(x, distance)]

/** Turf and roots that hang over the undercut bank: how far they stand out, how thick they are, metres, and how many roots there are per metre. */
const LIP = { out: 0.2, r: 0.15, every: 0.5, roots: 9, longest: 0.95 } as const

const overhang = (random: Random): readonly FallenWood[] => {
  const [from, to] = [SCARP[1]![0], SCARP.at(-2)![0]]
  const at = (x: number, out: number, drop: number): Vec3 => {
    const edge = scarpEdge(x)
    if (edge === null) throw new Error(`the undercut bank has no edge at ${x}`)
    return vec3(x, terrainHeight(x, zAt(x, edge + 0.3)) - drop, zAt(x, edge - out))
  }
  // Several short pieces that overlap: one long roll would look like a pipe.
  const turf = Array.from({ length: Math.floor((to - from) / (LIP.every * 2)) }, (_, n) => {
    const start = from + n * LIP.every * 2 + between(random, -0.15, 0.15)
    const r = LIP.r * between(random, 0.8, 1.3)
    const out = LIP.out * between(random, 0.5, 1.25)
    return wood(Array.from({ length: 5 }, (__, i): BranchNode => {
      const t = i / 4
      return { ...at(Math.min(to, Math.max(from, start + t * LIP.every * 3)), out * (0.6 + 0.4 * Math.sin(t * Math.PI)), r * 0.75), r: r * (0.55 + 0.45 * Math.sin(t * Math.PI)) }
    }), { moss: 1, skin: 'turf', rough: 0.35, solid: false })
  })
  const roots = Array.from({ length: Math.floor((to - from) * LIP.roots) }, () => {
    const x = between(random, from, to)
    const [top, long, swing] = [at(x, between(random, 0, LIP.out), 0.12), LIP.longest * between(random, 0.25, 1) ** 1.5, between(random, -0.25, 0.25)]
    const r = between(random, 0.004, 0.016)
    return wood(Array.from({ length: 6 }, (_, i): BranchNode => {
      const t = i / 5
      return { x: top.x + swing * t + 0.03 * Math.sin(t * 9 + x), y: top.y - long * t, z: top.z + 0.04 * Math.sin(t * 7 + x * 3), r: r * lerp(1, 0.3, t) }
    }), { moss: 0, solid: false })
  })
  return [...turf, ...roots]
}

/** Location 9: the trunk that lies from the upper edge of the undercut bank across the stream, without bark for years. */
export const PALE_TRUNK = { from: [-87.4, 5.3], to: [-84.4, -3.2], r: [0.15, 0.105] } as const

const paleTrunk = (): readonly FallenWood[] => {
  const [a, b] = [by(...PALE_TRUNK.from), by(...PALE_TRUNK.to)]
  const [start, end] = [terrainHeight(...a) + 0.12, terrainHeight(...b) + 0.14]
  const at = (t: number): BranchNode => ({
    x: lerp(a[0], b[0], t) + 0.12 * Math.sin(t * Math.PI), z: lerp(a[1], b[1], t), y: lerp(start, end, t) + 0.05 * Math.sin(t * 5), r: lerp(...PALE_TRUNK.r, t) * (1 + 0.05 * Math.sin(t * 25)),
  })
  // Its forked branches point upstream and down to the water.
  const branch = (t: number, dx: number, dy: number, dz: number): FallenWood => {
    const from = at(t)
    return wood(Array.from({ length: 6 }, (_, i): BranchNode => {
      const s = i / 5
      return { x: from.x + dx * s, y: from.y + dy * s - 0.12 * Math.sin(s * Math.PI), z: from.z + dz * s + 0.06 * Math.sin(s * 5), r: from.r * lerp(0.42, 0.1, s) }
    }), { moss: 0.05, skin: 'bare', solid: false })
  }
  return [wood(Array.from({ length: 13 }, (_, i) => at(i / 12)), { moss: 0.35, skin: 'bare' }), branch(0.5, 1.5, 0.25, -0.5), branch(0.62, -1.2, -0.45, -0.6), branch(0.74, 1.1, 0.5, -0.9), branch(0.86, -0.9, 0.3, -0.8)]
}

export const makeBank = (random: Random): Scene => ({
  wood: [...paleTrunk(), ...overhang(random), stump(WORLD_AXES, by(-85.4, 3), 0.12, 0.85, { moss: 0.1 }, [0.22, -0.1])], cuts: [], brackets: [],
})

/** Location 10: a thin trunk over the side brook, the tangle of roots at its mouth, dark trunks on the slope. */
export const makeConfluence = (random: Random): Scene => {
  const birch = lying(WORLD_AXES, { from: by(-153.6, -4.6), to: by(-149.8, -7.7), r: [0.1, 0.07], lift: [0.05, 0.12], bow: 0.15, moss: 0.15, skin: 'bare' })
  const dark = [lying(WORLD_AXES, { from: by(-157.6, -6.6), to: by(-155.6, -5), r: [0.13, 0.1], moss: 0.5 }), lying(WORLD_AXES, { from: by(-148.8, -9), to: by(-144.4, -8), r: [0.17, 0.11], moss: 0.8, bow: 0.1 })]
  const [x, z] = by(-147.2, -2.2)
  const tangle = Array.from({ length: 16 }, (_, n) => {
    const [angle, long, r] = [between(random, 0, Math.PI * 2), between(random, 0.4, 1.1), between(random, 0.008, 0.035)]
    return wood(Array.from({ length: 7 }, (__, i): BranchNode => {
      const t = i / 6
      const [px, pz] = [x + Math.cos(angle) * long * t + 0.06 * Math.sin(t * 7 + n), z + Math.sin(angle) * long * t + 0.06 * Math.cos(t * 6 + n)]
      return { x: px, z: pz, y: terrainHeight(px, pz) + lerp(0.14, 0.01, t) + 0.05 * Math.sin(t * 8 + n), r: r * lerp(1, 0.3, t) }
    }), { moss: between(random, 0, 0.6), solid: false })
  })
  return { wood: [birch, ...dark, ...tangle], cuts: [], brackets: [] }
}

/** Location 11: beside the path a small tree with its roots in the air, a sawn log, and a pale trunk down at the water. */
export const makeSlope = (random: Random): Scene => {
  const small = lying(WORLD_AXES, { from: by(...PLACED_SMALL.from), to: by(...PLACED_SMALL.to), r: [0.13, 0.07], lift: [0.3, 0.1], moss: 0.4 })
  const log = lying(WORLD_AXES, { from: by(-96.6, 10.3), to: by(-94.7, 10.6), r: [0.15, 0.14], parts: 5, moss: 0.4 })
  const pale = lying(WORLD_AXES, { from: by(-104.2, 4.3), to: by(-99.4, 2.3), r: [0.13, 0.08], lift: [0.05, 0.12], bow: 0.12, moss: 0.1, skin: 'bare' })
  return {
    wood: [small, ...rootPlate(small.nodes[0]!, small.nodes[1]!, { tree: UPROOTED.placedSmall, ring: 0.46, earth: 'earth', lumps: 5, arms: 9, threads: 26 }, random), log, pale],
    cuts: [cutOf(log, 'first', 0.4), cutOf(log, 'last', 0.4)], brackets: [],
  }
}
