import type { Vec3 } from '../core/math'

export { growTree } from './treeGrowth'

export interface BranchNode extends Vec3 {
  readonly r: number
  /** How far it goes along with somebody who pushes it, 0..1. Wood on the ground, which has none, stays where it is. */
  readonly gives?: number
}
export interface Branch {
  readonly nodes: readonly BranchNode[]
  /** 0 = trunk, higher = thinner. */
  readonly level: number
  /** Random phase so branches do not sway in step. */
  readonly phase: number
  /** How freely the start and the end move in the wind, 0..1. */
  readonly flex: readonly [number, number]
}
export interface TwigTip { readonly position: Vec3; readonly direction: Vec3 }
/** The finest twigs, too many for the simulation: only the picture shows them. */
export interface Twig { readonly from: Vec3 & Pick<BranchNode, 'gives'>; readonly to: Vec3; readonly r: number; readonly phase: number }
/** A main root. The trunk has a ridge above it. */
export interface Root {
  /** Which of the stems it belongs to. */
  readonly stem: number
  /** Direction from the stem, from +x toward +z, radians. */
  readonly angle: number
  /** 0..1, compared with the thickest there are. */
  readonly size: number
  readonly nodes: readonly BranchNode[]
}
export interface TreeSkeleton {
  readonly branches: readonly Branch[]
  readonly twigs: readonly Twig[]
  readonly roots: readonly Root[]
  readonly stems: readonly (readonly BranchNode[])[]
  readonly tips: readonly TwigTip[]
  readonly height: number
}

export type BarkKind = 'furrowed' | 'mossy' | 'smooth'

export interface Species {
  readonly name: string
  readonly bark: BarkKind
  readonly height: number
  readonly radius: number
  readonly stems: number
  /** Outward lean of each stem in a cluster, radians. */
  readonly spread: number
  /** Distance of stems from the middle of a cluster. */
  readonly footprint: number
  /** Sideways wander of the trunk. */
  readonly bend: number
  /** Height fraction where branches begin. */
  readonly clear: number
  /** Height fraction where the trunk parts into limbs that rise to the top. 1 = it goes through to the tip. */
  readonly fork: number
  /** Into how many. */
  readonly tops: number
  /** Limbs to the sides, between `clear` and `fork`. */
  readonly limbs: number
  readonly limbLength: number
  /** Angle between limb and trunk, radians. */
  readonly limbAngle: number
  /** Children per limb and per sub-branch. */
  readonly forks: readonly [number, number]
  /** Upward (+) or hanging (-) pull on limbs and twigs. */
  readonly lift: number
  /** How crooked they are: 0 a young beech, 1 an old oak. */
  readonly gnarl: number
  /** Twigs to the left and right only, in layers that catch the light (1), or to all sides (0). */
  readonly flat: number
  /** What is left of limbs that died in the shade, below the crown. */
  readonly stubs: number
  readonly flare: number
  /** Keeps dead leaves in winter (young beech, as in the photos). */
  readonly understorey: boolean
  /** A storm broke the top off: thickness of the trunk there, as a share of its foot. */
  readonly snapped?: number
  /** Long shoots and canes bend under their own weight: so much further than their foot the end of a stem leans, radians. */
  readonly arch?: number
  /** The least share of its leaves that it ever has: 1 stays green the whole year. */
  readonly evergreen?: number
}

const base: Omit<Species, 'name' | 'bark' | 'height' | 'radius'> = {
  stems: 1, spread: 0, footprint: 0, bend: 0.06, clear: 0.35, fork: 1, tops: 0, limbs: 13, limbLength: 0.27, limbAngle: 0.85,
  forks: [6, 5], lift: 0.12, gnarl: 0.3, flat: 0.5, stubs: 0, flare: 1, understorey: false,
}

export const SPECIES: readonly Species[] = [
  { ...base, name: 'oak', bark: 'furrowed', height: 21, radius: 0.27, clear: 0.34, fork: 0.56, tops: 3, limbs: 5, limbAngle: 1.05, bend: 0.05, gnarl: 0.9, flat: 0.15, lift: 0.1, stubs: 5 },
  { ...base, name: 'alder', bark: 'furrowed', height: 18, radius: 0.19, clear: 0.42, limbs: 16, limbLength: 0.17, limbAngle: 1.05, bend: 0.07, gnarl: 0.4, flat: 0.3, forks: [5, 5], stubs: 5 },
  { ...base, name: 'lime', bark: 'mossy', height: 20, radius: 0.24, clear: 0.36, fork: 0.56, tops: 3, limbs: 5, limbAngle: 0.75, bend: 0.05, lift: 0.14, stubs: 3 },
  { ...base, name: 'limeCluster', bark: 'mossy', height: 18, radius: 0.15, stems: 5, spread: 0.07, footprint: 0.42, clear: 0.42, fork: 0.67, tops: 2, limbs: 2, limbLength: 0.2, forks: [4, 4], limbAngle: 0.65, stubs: 1 },
  { ...base, name: 'hornbeam', bark: 'smooth', height: 14, radius: 0.13, clear: 0.15, fork: 0.5, tops: 3, limbs: 6, limbLength: 0.3, limbAngle: 1.12, bend: 0.13, lift: -0.03, gnarl: 0.6, flat: 0.8 },
  { ...base, name: 'beech', bark: 'smooth', height: 19, radius: 0.2, clear: 0.28, fork: 0.56, tops: 3, limbs: 6, limbLength: 0.27, bend: 0.06, limbAngle: 0.95, lift: 0.09, gnarl: 0.25, flat: 0.85, stubs: 3 },
  { ...base, name: 'crooked', bark: 'furrowed', height: 9, radius: 0.1, clear: 0.2, fork: 0.56, tops: 2, limbs: 6, limbLength: 0.36, bend: 0.3, limbAngle: 1.2, lift: -0.05, gnarl: 1, flat: 0.2 },
  { ...base, name: 'sapling', bark: 'smooth', height: 5.2, radius: 0.024, clear: 0.14, limbs: 14, limbLength: 0.26, limbAngle: 1.2, bend: 0.14, forks: [4, 3], lift: 0.02, gnarl: 0.3, flat: 0.95, flare: 0.2, understorey: true },
  { ...base, name: 'hazel', bark: 'smooth', height: 5.4, radius: 0.03, stems: 9, spread: 0.3, footprint: 0.2, clear: 0.35, fork: 0.67, tops: 2, limbs: 2, limbLength: 0.24, bend: 0.1, forks: [3, 3], lift: 0.05, gnarl: 0.4, flat: 0.8, flare: 0.2, understorey: true },
  { ...base, name: 'pole', bark: 'smooth', height: 11, radius: 0.055, clear: 0.45, fork: 0.72, tops: 2, limbs: 6, limbLength: 0.2, bend: 0.12, forks: [4, 4], gnarl: 0.4, flat: 0.7, stubs: 3, flare: 0.5 },
  { ...base, name: 'bush', bark: 'smooth', height: 2.1, radius: 0.013, stems: 12, spread: 0.42, footprint: 0.3, clear: 0.12, fork: 0.56, tops: 2, limbs: 3, limbLength: 0.34, limbAngle: 0.95, bend: 0.12, forks: [3, 3], gnarl: 0.8, flat: 0.3, flare: 0.1, understorey: true },
  // Trees of the photos 3, 6 and 11: an old beech that lost its top, two beeches from one foot, one with a trunk like an S, and a pair of oaks.
  { ...base, name: 'brokenBeech', bark: 'smooth', height: 9.5, radius: 0.46, clear: 0.42, limbs: 6, limbLength: 0.34, limbAngle: 1.05, bend: 0.09, lift: 0.1, gnarl: 0.7, flare: 1.9, snapped: 0.5 },
  { ...base, name: 'twinBeech', bark: 'smooth', height: 21, radius: 0.27, stems: 2, spread: 0.055, footprint: 0.3, clear: 0.34, fork: 0.56, tops: 2, limbs: 4, limbLength: 0.24, gnarl: 0.25, flat: 0.85, stubs: 2, flare: 1.7 },
  { ...base, name: 'bentBeech', bark: 'smooth', height: 15, radius: 0.17, clear: 0.32, fork: 0.61, tops: 2, limbs: 5, limbLength: 0.26, bend: 0.34, gnarl: 0.4, flat: 0.8, stubs: 2, flare: 1.4 },
  { ...base, name: 'twinOak', bark: 'furrowed', height: 19, radius: 0.23, stems: 2, spread: 0.13, footprint: 0.26, clear: 0.4, fork: 0.56, tops: 2, limbs: 4, limbLength: 0.24, gnarl: 0.9, flat: 0.15, stubs: 3, flare: 1.3 },
  // Bushes, see bushes.ts. Each has an outline of its own: a fountain of coarse shoots, a dense dome, a broom of rods, a mound of canes, a column.
  { ...base, name: 'elder', bark: 'furrowed', height: 3.1, radius: 0.023, stems: 6, spread: 0.16, footprint: 0.17, arch: 0.95, bend: 0.1, clear: 0.26, fork: 0.62, tops: 2, limbs: 2, limbLength: 0.24, limbAngle: 0.75, forks: [2, 2], lift: 0.04, gnarl: 0.35, flat: 0.3, flare: 0.1 },
  { ...base, name: 'hawthorn', bark: 'furrowed', height: 2.7, radius: 0.024, stems: 5, spread: 0.4, footprint: 0.12, clear: 0.12, fork: 0.5, tops: 2, limbs: 4, limbLength: 0.3, limbAngle: 1.15, bend: 0.22, forks: [3, 3], lift: 0.02, gnarl: 1, flat: 0.1, flare: 0.1 },
  { ...base, name: 'dogwood', bark: 'smooth', height: 1.8, radius: 0.007, stems: 15, spread: 0.2, footprint: 0.2, arch: 0.16, bend: 0.08, clear: 0.42, limbs: 4, limbLength: 0.17, limbAngle: 0.55, forks: [2, 1], lift: 0.16, gnarl: 0.25, flat: 0.3, flare: 0.1 },
  { ...base, name: 'bramble', bark: 'smooth', height: 0.85, radius: 0.0072, stems: 11, spread: 0.45, footprint: 0.22, arch: 2.25, bend: 0.2, clear: 0.12, limbs: 7, limbLength: 0.42, limbAngle: 1, forks: [1, 1], lift: 0.1, gnarl: 0.5, flat: 0.6, flare: 0.1, evergreen: 0.35 },
  { ...base, name: 'juniper', bark: 'furrowed', height: 2.3, radius: 0.026, stems: 3, spread: 0.05, footprint: 0.1, clear: 0.03, limbs: 15, limbLength: 0.17, limbAngle: 0.75, bend: 0.12, forks: [3, 2], lift: 0.3, gnarl: 0.4, flat: 0, flare: 0.1, evergreen: 1 },
]

/** Every species grows in so many different shapes. */
export const SHAPES_PER_SPECIES = 2

export const speciesIndex = (name: string): number => {
  const index = SPECIES.findIndex((s) => s.name === name)
  if (index < 0) throw new Error(`Unknown species: ${name}`)
  return index
}
