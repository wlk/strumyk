import { clamp01, lerp, smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import type { Ground } from '../../world/ground'
import { terrainMasks } from '../../world/terrain'

/** Clods are worked out for squares of so many cells of the ground, and only again for those where somebody digs. */
export const BLOCK = 8
/** In each cell of the ground there are places for so many crumbs and clods. Radii, metres, and how much more of them are small than large. */
const CRUMBS = { places: 14, radius: [0.003, 0.0125], small: 1.7 } as const
const CLODS = { places: 2, radius: [0.0125, 0.055], small: 2.4 } as const
/** The share of these places that is taken: on a heap, in a hole, and where a few crumbs lie around it. More clods lie at the foot of a slope, they roll down. */
const TAKEN = { heap: { crumbs: 0.85, clods: 0.5 }, hole: { crumbs: 0.5, clods: 0.2 }, strewn: { crumbs: 0.8, clods: 0.2 }, foot: 0.4 } as const
/** Soil that lies higher than `strewn` is a heap. Below it only crumbs lie there, all that find room from `many` on, and less than `least` is none. Metres. */
const HIGH = { least: 0.002, many: 0.009, strewn: 0.021 } as const
/** Clods lie in groups: so many of these are along a metre, and there are so many times more or fewer of them here and there. */
const GROUPS = { perMetre: 5.5, more: 0.75 } as const
/** Walls of a hole that rise more than this per metre keep no clods, and only this share of the crumbs. A heap is made of them, and as steep as they hold. */
const STEEP = { hole: [0.75, 1.05], heap: [1.15, 1.6], crumbs: 0.45 } as const
/** Yellow earth comes to light in this depth, metres. The share of it down there, above it, and on a heap. */
const OCHRE = { from: 0.1, to: 0.24, below: 0.72, above: 0.06, heaped: 0.34 } as const
/** Each clod shows as soon as the ground has changed by so much, metres. */
const APPEARS = [0.002, 0.008] as const
/** What is mostly sand has no clods. */
const SANDY = 0.45

/** Everything that lies in one block, as numbers for the graphics card (`clodNumbers.ts`): small ones and large ones are drawn in different ways. */
export interface Lying { readonly crumbs: Float32Array; readonly clods: Float32Array }
const NOTHING: Lying = { crumbs: new Float32Array(0), clods: new Float32Array(0) }

/** 0..1, always the same for one place in one cell. */
const chance = (i: number, k: number, what: number): number => noise2(i * 5 + what * 131, k * 5 - what * 71) / 2 + 0.5

/** How the ground is at a cell: its change, how steep it is there, and whether that is the foot of a slope (0..1). */
interface Cell { readonly change: number; readonly steep: number; readonly foot: number }
const cellAt = (ground: Ground, c: number): Cell => {
  const { nz, cell, change } = ground
  const [here, ahead, behind, left, right] = [c, c + nz, c - nz, c + 1, c - 1].map((at) => ground.cellHeight(at)) as [number, number, number, number, number]
  return {
    change: change[c]!, steep: Math.hypot(ahead - behind, left - right) / (2 * cell),
    foot: clamp01(((ahead + behind + left + right) / 4 - here) / 0.03),
  }
}
/** `group`: how many more or fewer lie in this place, around 1. */
const takenOf = ({ change, steep, foot }: Cell, group: number): { readonly crumbs: number; readonly clods: number } => {
  const [from, to] = change < 0 ? STEEP.hole : STEEP.heap
  const level = 1 - smoothstep(from, to, steep)
  const isStrewn = change > 0 && change <= HIGH.strewn
  const share = group * (isStrewn ? clamp01(change / HIGH.many) : 1)
  const { crumbs, clods } = isStrewn ? TAKEN.strewn : change < 0 ? TAKEN.hole : TAKEN.heap
  return { crumbs: crumbs * share * lerp(STEEP.crumbs, 1, level), clods: (clods + (isStrewn ? 0 : foot * TAKEN.foot)) * share * level }
}
/** The share of yellow earth in soil that comes out of ground which is changed by so much. Soil out of the bag is mixed, as on a heap. */
export const ochreAt = (change: number): number =>
  (change >= 0 ? OCHRE.heaped : lerp(OCHRE.above, OCHRE.below, smoothstep(OCHRE.from, OCHRE.to, -change)))

type Kind = typeof CRUMBS | typeof CLODS
/** The numbers of one clod. `n`: which place in its cell it has. */
const writeClod = (into: number[], ground: Ground, [i, k]: readonly [number, number], column: number, n: number, kind: Kind, ochre: number): void => {
  const some = (what: number): number => chance(column, k, n * 8 + what)
  const [x, z] = [ground.minX + (i + some(1)) * ground.cell, ground.minZ + (k + some(2)) * ground.cell]
  const radius = kind.radius[0] + (kind.radius[1] - kind.radius[0]) * some(3) ** kind.small
  const [turn, tip] = [some(4) * Math.PI, (some(5) - 0.5) * 0.9]
  const [sin, cos, sinTip, cosTip] = [Math.sin(turn), Math.cos(turn), Math.sin(tip), Math.cos(tip)]
  into.push(
    x, ground.nearHeight(x, z) - ground.changeAt(x, z), z, lerp(...APPEARS, some(6)),
    cos * sinTip, sin * cosTip, -sin * sinTip, cos * cosTip,
    radius * lerp(0.85, 1.35, some(4)), radius * lerp(0.45, 0.85, some(5)), radius * lerp(0.75, 1.15, some(7)), some(7) < ochre ? 1 : 0,
  )
}

/** Which cells are mostly sand. The ground does not change in this, and it takes long to find out: every cell is asked about once. */
export const sandyCells = ({ minX, minZ, cell, nz }: Ground): ((i: number, k: number) => boolean) => {
  const known = new Map<number, boolean>()
  return (i, k) => {
    const c = i * nz + k
    const isSandy = known.get(c) ?? terrainMasks(minX + (i + 0.5) * cell, minZ + (k + 0.5) * cell).sand > SANDY
    known.set(c, isSandy)
    return isSandy
  }
}

/** All that lies in the block with this first cell. `share`: how many of them are drawn, 0..1. The same for everybody, and it does not depend on when somebody dug there. */
export const clodsIn = (ground: Ground, i0: number, k0: number, share: number, isSandy = sandyCells(ground)): Lying => {
  const { nz, nx, cell, change } = ground
  const first = Math.round(ground.minX / cell)
  const [crumbs, clods]: [number[], number[]] = [[], []]
  for (let i = Math.max(1, i0); i < Math.min(nx - 1, i0 + BLOCK); i++) for (let k = Math.max(1, k0); k < Math.min(nz - 1, k0 + BLOCK); k++) {
    const c = i * nz + k
    if (Math.abs(change[c]!) < HIGH.least || isSandy(i, k)) continue
    const at = cellAt(ground, c)
    const group = 1 + GROUPS.more * noise2((i + first) * cell * GROUPS.perMetre, k * cell * GROUPS.perMetre + 300)
    const [taken, ochre] = [takenOf(at, group), ochreAt(at.change)]
    const isTaken = (n: number, of: number): boolean => chance(i + first, k, n * 8 + 100) < of && chance(i + first, k, n * 8 + 101) < share
    for (let n = 0; n < CRUMBS.places; n++) if (isTaken(n, taken.crumbs)) writeClod(crumbs, ground, [i, k], i + first, n, CRUMBS, ochre)
    for (let n = CRUMBS.places; n < CRUMBS.places + CLODS.places; n++) if (isTaken(n, taken.clods)) writeClod(clods, ground, [i, k], i + first, n, CLODS, ochre)
  }
  return crumbs.length + clods.length === 0 ? NOTHING : { crumbs: Float32Array.from(crumbs), clods: Float32Array.from(clods) }
}
