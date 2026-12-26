import { clamp01, smoothstep, vec3, type Vec3 } from '../../core/math'
import { fbm2 } from '../../core/noise'
import { between, type Random } from '../../core/random'
import type { BranchNode } from '../treeSkeleton'
import { pointIn } from './blocks'
import { lengthOf, placeOn, type Wall } from './masonry'

/** One leaf. `out` points away from what it grows on; `loose` is 0 on the wall and 1 at the end of a strand that hangs free. */
export interface IvyLeaf { readonly position: Vec3; readonly out: Vec3; readonly size: number; readonly seed: number; readonly loose: number }
export interface Ivy { readonly leaves: readonly IvyLeaf[]; readonly vines: readonly (readonly BranchNode[])[] }

/** Where ivy grows: on one face of a wall (`side` as in placeOn), with roots between two places along it. */
export interface Patch { readonly side: 1 | -1; readonly from: number; readonly to: number; readonly count: number; readonly height: number; /** 0..1, how much of the wall is hidden by leaves. */ readonly cover?: number }

const STEP = 0.11
const STEM = 0.011
/** Leaves on both sides of a stem, and how far they reach. */
const LEAVES = { perStep: 4.2, spread: 0.13, size: [0.045, 0.1], lift: [0.03, 0.075] } as const
/** Free room around doors and windows. */
const MARGIN = 0.06

type Spot = readonly [along: number, y: number]
type OnWall = (along: number, y: number, lift: number) => Vec3

const faceOf = (wall: Wall, side: number): { readonly at: OnWall; readonly out: Vec3 } => {
  const at: OnWall = (along, y, lift) => pointIn(wall.frame, placeOn(wall, along, side * (wall.thickness / 2 + lift)), y)
  const [near, far] = [at(0, 0, 0), at(0, 0, 1)]
  return { at, out: vec3(far.x - near.x, 0, far.z - near.z) }
}

const isOpen = (wall: Wall, [along, y]: Spot): boolean => (wall.openings ?? []).some(({ at, width, bottom, spring, arched }) => {
  const [r, off] = [width / 2 + MARGIN, Math.abs(along - at)]
  if (off > r || y < bottom) return false
  return y < spring + (arched ? Math.sqrt(r * r - off * off) : MARGIN)
})
const isOnWall = (wall: Wall, spot: Spot): boolean => spot[0] > 0.02 && spot[0] < lengthOf(wall) - 0.02 && spot[1] < wall.top(spot[0]) + 0.05 && !isOpen(wall, spot)

/** The way of one stem up the wall. It turns away from windows and ends at the broken edge. */
const climb = (wall: Wall, along: number, low: number, height: number, random: Random): readonly Spot[] => {
  const way: Spot[] = [[along, low]]
  let heading = between(random, -0.7, 0.7)
  for (let grown = 0; grown < height; grown += STEP) {
    heading = heading * 0.93 + between(random, -0.34, 0.34)
    const [s, y] = way.at(-1)!
    const next: Spot = [s + Math.sin(heading) * STEP, y + Math.cos(heading) * STEP]
    if (isOnWall(wall, next)) { way.push(next); continue }
    if (next[1] > wall.top(Math.min(lengthOf(wall), Math.max(0, next[0])))) break
    heading = -heading * 1.4
  }
  return way
}

/** Stems that climb up a wall, thick with leaves at the foot and thinner toward their ends. */
export const climbingIvy = (wall: Wall, patch: Patch, low: number, random: Random): Ivy => {
  const { at, out } = faceOf(wall, patch.side)
  const ways = Array.from({ length: patch.count }, () => climb(wall, between(random, patch.from, patch.to), low, patch.height * between(random, 0.55, 1.1), random))
  const leaves = ways.flatMap((way) => way.flatMap(([s, y], n): readonly IvyLeaf[] => {
    const age = 1 - n / Math.max(12, way.length)
    return Array.from({ length: Math.floor(LEAVES.perStep * (0.45 + 0.75 * age) + random()) }, (): readonly [Spot, number] => {
      const reach = LEAVES.spread * (0.5 + age)
      return [[s + between(random, -reach, reach), y + between(random, -0.09, 0.09)], random()]
    }).filter(([spot]) => isOnWall(wall, spot)).map(([[a, b], seed]) => ({
      position: at(a, b, between(random, ...LEAVES.lift)), out, seed, loose: 0, size: between(random, ...LEAVES.size) * (0.7 + 0.5 * age),
    }))
  }))
  return { leaves, vines: ways.filter((way) => way.length > 3).map((way) => way.map(([s, y], n) => ({ ...at(s, y, 0.02), r: STEM * (1.25 - n / way.length) }))) }
}

/** A strand that hangs down from an edge and sways in the wind. */
export const hangingStrand = (from: Vec3, out: Vec3, long: number, random: Random): Ivy => {
  const count = Math.max(3, Math.round(long / 0.07))
  const [dx, dz] = [between(random, -0.09, 0.09), between(random, -0.09, 0.09)]
  const nodes = Array.from({ length: count + 1 }, (_, n): BranchNode => {
    const t = n / count
    const free = smoothstep(0, 0.25, t) * 0.05
    return { x: from.x + out.x * free + dx * t, y: from.y - long * t, z: from.z + out.z * free + dz * t, r: 0.006 * (1.2 - t) }
  })
  const leaves = nodes.flatMap((node, n): readonly IvyLeaf[] => Array.from({ length: n === 0 ? 5 : 2 }, () => {
    const angle = random() * Math.PI * 2
    const [x, z] = [Math.cos(angle), Math.sin(angle)]
    return {
      position: vec3(node.x + x * 0.03, node.y + between(random, -0.02, 0.02), node.z + z * 0.03), out: vec3(out.x * 0.6 + x, 0.15, out.z * 0.6 + z),
      size: between(random, 0.04, 0.08) * (1.15 - 0.4 * (n / count)), seed: random(), loose: n / count,
    }
  }))
  return { leaves, vines: [nodes] }
}

/** Leaves per square metre where they hide the wall. */
const DENSE = 420
/** Old ivy: leaves over leaves in patches with ragged edges, wide at the foot of the wall. */
export const ivyCarpet = (wall: Wall, { side, from, to, height, cover = 0 }: Patch, low: number, random: Random): readonly IvyLeaf[] => {
  if (cover === 0) return []
  const { at, out } = faceOf(wall, side)
  const [reach, shift] = [1.1, random() * 90]
  const count = Math.round((to - from + 2 * reach) * height * DENSE)
  return Array.from({ length: count }, (): IvyLeaf | null => {
    const [s, up, chance] = [between(random, from - reach, to + reach), random() * height, random()]
    const beside = Math.max(from - s, s - to, 0) / reach
    const thick = cover * 1.15 - 0.5 * (up / height) ** 1.5 - 1.7 * beside + fbm2(s * 0.8 + shift, up * 0.8, 3) * 1.25
    if (chance > smoothstep(0.05, 0.6, thick) || !isOnWall(wall, [s, low + up])) return null
    return { position: at(s, low + up, between(random, 0.03, 0.06 + 0.16 * clamp01(thick))), out, seed: random(), loose: 0.1 * clamp01(thick), size: between(random, 0.06, 0.155) }
  }).filter((leaf): leaf is IvyLeaf => leaf !== null)
}

/** A cushion of ivy that has grown over the broken edge. */
export const ivyMound = (middle: Vec3, radius: number, random: Random): readonly IvyLeaf[] => Array.from({ length: Math.round(620 * radius ** 1.6) }, () => {
  const [angle, up] = [random() * Math.PI * 2, between(random, -0.35, 1)]
  const flat = Math.sqrt(1 - up * up)
  const r = radius * between(random, 0.72, 1.08)
  const out = vec3(Math.cos(angle) * flat, up, Math.sin(angle) * flat)
  return { position: vec3(middle.x + out.x * r, middle.y + out.y * r * 0.72, middle.z + out.z * r), out, seed: random(), loose: 0.2, size: between(random, 0.075, 0.14) }
})

export const mergeIvy = (parts: readonly Ivy[]): Ivy => ({ leaves: parts.flatMap(({ leaves }) => leaves), vines: parts.flatMap(({ vines }) => vines) })
