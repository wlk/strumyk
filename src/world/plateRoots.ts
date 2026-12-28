import { add, lerp, lerp3, scale, vec3, type Vec3 } from '../core/math'
import { noise2 } from '../core/noise'
import { between, type Random } from '../core/random'
import type { FallenWood } from './layout'
import { trunkPoint, wallPoint, type RootWall } from './rootWall'
import { terrainHeight } from './terrain'
import type { BranchNode } from './treeSkeleton'

/**
 * The roots of a torn-out tree. Only the picture has them. Lengths and thicknesses are shares of the radius of the wall, unless
 * something else is said.
 */

/**
 * The trunk parts into these: they run over the front of the wall and into the ground. Shares of the trunk: how thick they are, how
 * far from its middle they begin (`from`), and how far from the wall (`along`). `bend`: so far they turn aside on their way, radians.
 */
const MAIN = { count: 8, thick: [0.3, 0.46], from: 0.45, along: [0.9, 1.5], over: 0.3, out: [0.75, 1.12], bend: 0.35 } as const
/** What held the tree from below: over the side of the hollow. `off`: so far from it their ends stand. `bend` in radians. */
const BACK = { count: 15, thick: [0.02, 0.05], from: [0.05, 0.45], out: [0.7, 1.25], off: 0.14, bend: 0.7 } as const
/** Some of them tore off short, and stand out in all directions, but rather down than up. */
const TORN_OFF = { count: 9, thick: [0.025, 0.055], out: [0.15, 0.8], long: [0.1, 0.32], aside: 0.5, up: 0.2 } as const
/** On the sides roots still go into the ground: `long` to the side of the wall and `turned` before (below 0) or behind it, `under` metres deep. `around`: where they begin, radians below its middle. */
const HOLDING = { each: 5, thick: [0.012, 0.04], out: [0.55, 0.97], around: [-0.3, 0.6], long: [0.12, 0.6], turned: [-0.75, 0.35], rise: 0.05, under: 0.12 } as const
/**
 * Pale thin roots, for every metre of the radius. `edge`: this share of them stands around the edge, the others come out of the faces, most
 * of them (`back`) on the side of the hollow. They hang down by `hang` metres and are `thick` metres. None begins further than `low` radians below the middle, where the ground is close.
 */
const FINE = { perMetre: 62, thick: [0.003, 0.0095], reach: [0.12, 0.5], hang: [0.12, 0.7], edge: 0.6, back: 0.7, low: 0.35, atEdge: [0.86, 1], onFace: [0.25, 0.9], aside: 0.65 } as const
/** For each kind: into how many parts a root is divided, how thin its end is as a share of its beginning, how crooked it is as a share of the radius, and its moss. */
const HABIT = {
  main: { parts: 14, thin: 0.16, crooked: 0.08, moss: 0.35 },
  back: { parts: 14, thin: 0.2, crooked: 0.09, moss: 0.1 },
  tornOff: { parts: 3, thin: 0.75, crooked: 0.03, moss: 0.1 },
  holding: { parts: 12, thin: 0.45, crooked: 0.1, moss: 0.25 },
  fine: { parts: 10, thin: 0.35, crooked: 0.045, moss: 0 },
} as const
type Kind = keyof typeof HABIT
/** Bends for every root, and how soon it gets thin: roots lose most of their thickness near the trunk. */
const WINDING = { bends: 3.1, thins: 0.8 } as const

interface Way { readonly from: Vec3; readonly over: Vec3; readonly to: Vec3; readonly thick: number }

/** A root that bends from one place toward a second and to a third, crooked as roots are. */
const rootAlong = (kind: Kind, { radius }: RootWall, { from, over, to, thick }: Way, random: Random): FallenWood => {
  const { parts, thin, crooked, moss } = HABIT[kind]
  const seed = random() * 90
  const nodes = Array.from({ length: parts + 1 }, (_, n): BranchNode => {
    const t = n / parts
    const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t]
    const wind = (row: number): number => noise2(t * WINDING.bends + seed, row * 7.3 + seed) * crooked * radius * Math.min(1, t * 3)
    return {
      x: a * from.x + b * over.x + c * to.x + wind(0), y: a * from.y + b * over.y + c * to.y + wind(1), z: a * from.z + b * over.z + c * to.z + wind(2),
      r: thick * lerp(1, thin, t ** WINDING.thins),
    }
  })
  return { nodes, moss, solid: false, skin: kind === 'fine' ? 'bare' : 'smooth' }
}

const mainRoots = (wall: RootWall, random: Random): readonly FallenWood[] => Array.from({ length: MAIN.count }, (_, n) => {
  const { trunk } = wall
  const angle = ((n + between(random, -0.3, 0.3)) / MAIN.count) * Math.PI * 2 + 0.3
  const bend = angle + between(random, -MAIN.bend, MAIN.bend)
  const thick = trunk * between(random, ...MAIN.thick)
  const out = between(random, ...MAIN.out)
  const at = trunkPoint(wall, angle, trunk * MAIN.from, wall.thickness * 0.5 + trunk * between(random, ...MAIN.along))
  const over = add(wallPoint(wall, angle, MAIN.over, -1), scale(wall.axis, -thick * 0.6))
  const to = wallPoint(wall, bend, out, -0.8)
  return rootAlong('main', wall, { from: at, over, to, thick }, random)
})

const backRoots = (wall: RootWall, random: Random): readonly FallenWood[] => {
  const { radius, axis } = wall
  const long = Array.from({ length: BACK.count }, (_, n) => {
    const angle = ((n + random()) / BACK.count) * Math.PI * 2
    const bend = angle + between(random, -BACK.bend, BACK.bend)
    const [begins, ends, thick] = [between(random, ...BACK.from), between(random, ...BACK.out), radius * between(random, ...BACK.thick)]
    const over = add(wallPoint(wall, (angle + bend) / 2, (begins + ends) / 2, 1), scale(axis, thick * 1.6))
    const to = add(wallPoint(wall, bend, ends, 0.7), scale(axis, radius * between(random, 0, BACK.off)))
    return rootAlong('back', wall, { from: wallPoint(wall, angle, begins, 0.8), over, to, thick }, random)
  })
  const short = Array.from({ length: TORN_OFF.count }, () => {
    const [angle, thick] = [random() * Math.PI * 2, radius * between(random, ...TORN_OFF.thick)]
    const from = wallPoint(wall, angle, between(random, ...TORN_OFF.out), 0.7)
    const way = add(scale(axis, 1), vec3(between(random, -TORN_OFF.aside, TORN_OFF.aside), between(random, -TORN_OFF.aside, TORN_OFF.up), between(random, -TORN_OFF.aside, TORN_OFF.aside)))
    const to = add(from, scale(way, radius * between(random, ...TORN_OFF.long)))
    return { ...rootAlong('tornOff', wall, { from, over: lerp3(from, to, 0.5), to, thick }, random), torn: [false, true] as const }
  })
  return [...long, ...short]
}

const holdingRoots = (wall: RootWall, random: Random): readonly FallenWood[] => {
  const { radius, side, axis } = wall
  return [1, -1].flatMap((hand) => Array.from({ length: HOLDING.each }, () => {
    const thick = radius * between(random, ...HOLDING.thick)
    // Out of the side of the wall, from a little above its middle down to where the ground is near.
    const angle = Math.PI / 2 - hand * (Math.PI / 2 + between(random, ...HOLDING.around))
    const from = wallPoint(wall, angle, between(random, ...HOLDING.out), between(random, -1, 1))
    const aside = add(from, add(scale(side, hand * radius * between(random, ...HOLDING.long)), scale(axis, radius * between(random, ...HOLDING.turned))))
    const to = vec3(aside.x, terrainHeight(aside.x, aside.z) - HOLDING.under, aside.z)
    const over = vec3(lerp(from.x, to.x, 0.75), Math.max(from.y, terrainHeight(from.x, from.z)) + HOLDING.rise * radius, lerp(from.z, to.z, 0.75))
    return rootAlong('holding', wall, { from, over, to, thick }, random)
  }))
}

const fineRoots = (wall: RootWall, random: Random): readonly FallenWood[] => {
  const { radius, side, up, axis } = wall
  return Array.from({ length: Math.round(FINE.perMetre * radius) }, () => {
    const isEdge = random() < FINE.edge
    const angle = between(random, -FINE.low, Math.PI + FINE.low)
    const [out, face] = isEdge ? [between(random, ...FINE.atEdge), between(random, -FINE.aside, FINE.aside)] : [between(random, ...FINE.onFace), random() < FINE.back ? 1 : -1]
    const from = wallPoint(wall, angle, out, face)
    const reach = radius * between(random, ...FINE.reach)
    const away = isEdge ? add(scale(side, Math.cos(angle)), add(scale(up, Math.sin(angle) * 0.8), scale(axis, between(random, -FINE.aside, FINE.aside)))) : add(scale(axis, face), scale(side, between(random, -FINE.aside, FINE.aside)))
    const over = add(from, scale(away, reach * 0.75))
    const end = add(from, scale(away, reach))
    const hangs = end.y - between(random, ...FINE.hang)
    const thick = between(random, ...FINE.thick)
    // What reaches the ground lies on it.
    const to = vec3(end.x, Math.max(hangs, terrainHeight(end.x, end.z) + 0.01), end.z)
    return rootAlong('fine', wall, { from, over, to, thick }, random)
  })
}

/** All roots of a wall. */
export const growPlateRoots = (wall: RootWall, random: Random): readonly FallenWood[] =>
  [...mainRoots(wall, random), ...backRoots(wall, random), ...holdingRoots(wall, random), ...fineRoots(wall, random)]
