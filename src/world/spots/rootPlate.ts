import { add, lerp, scale, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { FallenWood } from '../layout'
import { rootWallOf } from '../rootWall'
import type { BranchNode } from '../treeSkeleton'
import type { Uprooted } from '../uprooted'
import { wood } from './timber'

export interface PlateSpec {
  /** The hollow that belongs to it, and the size of the wall of earth. */
  readonly tree: Uprooted
  /** Its arms and thin roots begin on a ring as wide as this, metres. Saved walks know where that is, see `forestMark`. */
  readonly ring: number
  readonly earth: 'clay' | 'earth'
  /** Clods on its face. */
  readonly lumps: number
  /** Thick arms around the rim, and thin pale roots that hang from it. */
  readonly arms: number
  readonly threads: number
}

/** Share of the radius along the thickness of a lump, from the side of the trunk to the one that lay in the ground. */
const PROFILE = [0.3, 0.7, 0.95, 1, 0.9, 0.66, 0.3] as const
const ROUGH = 0.42
const SPOKES = 9
/** The clods sit so far out from the middle, and are so large, as shares of the radius of the ring. */
const LUMP = { out: 0.52, size: [0.13, 0.25] } as const
/** How far thin roots hang down, metres. */
const HANG = [0.2, 0.75] as const

interface Wheel { readonly middle: Vec3; readonly axis: Vec3; readonly side: Vec3; readonly up: Vec3 }
const onRim = ({ middle, side, up, axis }: Wheel, angle: number, radius: number, back: number): Vec3 =>
  add(middle, add(add(scale(side, Math.cos(angle) * radius), scale(up, Math.sin(angle) * radius)), scale(axis, back)))

/** Arms begin inside the earth and wind back toward the trunk or away from it, as they were torn. */
const arm = (wheel: Wheel, angle: number, { ring: radius, earth }: PlateSpec, random: Random): FallenWood => {
  const [reach, thick] = [radius * between(random, 0.35, 0.95), radius * between(random, 0.018, 0.05)]
  const [bend, twist, wind] = [between(random, -0.6, 0.6), between(random, -0.9, 0.9), between(random, 0, 6)]
  return wood(Array.from({ length: 9 }, (_, i): BranchNode => {
    const t = i / 8
    const p = onRim(wheel, angle + twist * t * t + 0.12 * Math.sin(t * 9 + wind), radius * 0.55 + reach * t, radius * (bend * t + 0.07 * Math.sin(t * 7 + wind)))
    return { ...p, y: p.y - 0.12 * t * t, r: lerp(thick, thick * 0.2, t) }
  }), { moss: between(random, 0, 0.5), solid: false, skin: random() < 0.6 ? earth : 'smooth' })
}

const thread = (wheel: Wheel, { ring: radius }: PlateSpec, random: Random): FallenWood => {
  const [angle, hang, back] = [between(random, -0.5, Math.PI + 0.5), between(random, ...HANG), between(random, 0, 0.25)]
  const root = onRim(wheel, angle, radius * between(random, 0.75, 1), back)
  const out = onRim(wheel, angle, radius * between(random, 1.1, 1.5), back + between(random, 0, 0.3))
  const r = between(random, 0.004, 0.011)
  return wood(Array.from({ length: 7 }, (_, i): BranchNode => {
    const t = i / 6
    return { x: lerp(root.x, out.x, t) + 0.03 * Math.sin(t * 9 + angle), y: lerp(root.y, out.y, t) - hang * t * t, z: lerp(root.z, out.z, t) + 0.03 * Math.cos(t * 8 + angle), r: r * lerp(1, 0.4, t) }
  }), { moss: 0, solid: false, skin: 'bare' })
}

/** What a falling tree tore out of the ground: a wall of earth and roots that stands upright at the foot of the trunk. */
export const rootPlate = (foot: BranchNode, next: Vec3, spec: PlateSpec, random: Random): readonly FallenWood[] => {
  const { ring, tree: { radius, thickness } } = spec
  const wall = rootWallOf(foot, next, spec.tree)
  const { axis, side, up } = wall
  const wheel: Wheel = { middle: foot, axis, side, up }
  // The first piece shows the wall, the others are clods on it: the face of a flat one would look like a board.
  const lumps = Array.from({ length: spec.lumps + 1 }, (_, n) => {
    const [angle, out, size] = n === 0 ? [0, 0, 0.75] : [(n / spec.lumps) * Math.PI * 2 + between(random, -0.3, 0.3), LUMP.out * between(random, 0.75, 1.15), between(random, ...LUMP.size)]
    const [middle, thick] = [onRim(wheel, angle, ring * out, between(random, -0.08, 0.12) * thickness), thickness * between(random, 0.7, 1.05)]
    const nodes = PROFILE.map((share, i): BranchNode => ({ ...add(middle, scale(axis, (i / (PROFILE.length - 1) - 0.35) * thick)), r: share * size * ring }))
    return { ...wood(nodes, { moss: 0.12, solid: false, skin: spec.earth, rough: ROUGH }), ...(n === 0 ? { wall } : {}) }
  })
  // A capsule as wide as the wall would also be as thick as that: spokes inside it stop the player and the water instead.
  // One of them stands upright, in the way of whoever comes along the top of the trunk.
  const spokes = Array.from({ length: SPOKES }, (_, n) => {
    const end = onRim(wheel, Math.PI / 2 + (n / SPOKES) * Math.PI * 2, radius * 0.72, 0)
    return wood([{ ...onRim(wheel, 0, 0, 0.12 * thickness), r: thickness * 0.36 }, { ...end, r: thickness * 0.3 }], { moss: 0.12, skin: spec.earth })
  })
  return [
    ...lumps, ...spokes,
    ...Array.from({ length: spec.arms }, (_, n) => arm(wheel, (n / spec.arms) * Math.PI * 2 + between(random, -0.25, 0.25), spec, random)),
    ...Array.from({ length: spec.threads }, () => thread(wheel, spec, random)),
  ]
}
