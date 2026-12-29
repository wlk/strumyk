import { smoothstep } from '../core/math'
import { fbm2 } from '../core/noise'
import { litterDepth } from '../world/litter'
import { nicheAt, type Niche } from '../world/niche'
import { meadowWeight, zAt } from '../world/stream'
import type { Accept, Kind, Strength } from './plants'
import { bilberry, creepingIvy, horsetail, lily, nettle, sedge, seedling, sorrel } from './undergrowthShapes'

export type UndergrowthName = 'sedge' | 'ivy' | 'seedling' | 'bilberry' | 'sorrel' | 'nettle' | 'horsetail' | 'lily'

interface Plan extends Pick<Kind, 'shape' | 'scale' | 'until' | 'hasPictures' | 'onLand'> {
  readonly strength: Strength
  /** Plants on a square metre in the middle of a patch. */
  readonly dense: number
  /** How far one patch is from the next, metres, and the noise above which there is one: 0.1 leaves about 35 % of the ground, 0.3 about 12 %. */
  readonly patch: readonly [apart: number, above: number]
  /** How well it grows at a place, 0..1. */
  readonly likes: (place: Niche) => number
  /** Also grows in the meadow. */
  readonly inMeadow?: boolean
  /** Low plants are smothered where fallen leaves lie deeper than this, metres. */
  readonly smothered?: number
}

/** Metres to both sides of the stream on which they grow. How well each kind likes a place holds everywhere. */
const REACH = 14
/** Patches end within so much of the noise. */
const EDGE = 0.12
/**
 * No region has all kinds: whoever walks on meets others, and every kind in a strip of ground costs a draw call. Regions are about so
 * long, metres. A kind is missing where its noise is below `none`, and complete from `all` on. In between it has fewer patches: up to
 * `less` is added to the noise above which there is one.
 */
const REGIONS = { long: 48, none: -0.04, all: 0.03, less: 0.3 } as const
/** The seed of the first kind: those in groundCover.ts have the numbers below. */
const FIRST_SEED = 14

const above = (from: number, to: number, value: number): number => smoothstep(from, to, value)
const below = (from: number, to: number, value: number): number => 1 - smoothstep(from, to, value)

/** Each kind with a shape, months and places of its own. In late autumn only the first four are left, as in the photos. */
const PLANS: Readonly<Record<UndergrowthName, Plan>> = {
  // Loose groups on wet banks, green through the winter.
  sedge: {
    shape: sedge, strength: ({ snowCover }) => 1.1 - snowCover * 0.55, dense: 1.6, patch: [5, 0.02], scale: [0.65, 1.15], until: 38, inMeadow: true,
    likes: ({ wet, away }) => above(0.35, 0.7, wet) * below(1.5, 5.5, away),
  },
  // Carpets on moist ground in the shade. Snow lies on nearly all of it.
  ivy: {
    shape: creepingIvy, strength: ({ snowCover }) => 1.1 - snowCover * 1.1, dense: 4, patch: [7, 0.22], scale: [0.75, 1.3], until: 40, hasPictures: true, smothered: 0.08,
    likes: ({ wet, light, away }) => above(0.03, 0.15, wet) * below(0.45, 0.7, wet) * below(0.3, 0.6, light) * above(0.6, 1.5, away),
  },
  // Where the old trees drop their nuts, and light comes down now and then.
  seedling: {
    onLand: 1, shape: seedling, strength: ({ snowCover }) => 1.1 - snowCover * 0.35, dense: 1.1, patch: [7, 0.1], scale: [0.6, 1.45], until: 42, hasPictures: true,
    likes: ({ wet, light, away }) => below(0.35, 0.6, wet) * below(0.35, 0.7, light) * above(0.5, 2.5, away),
  },
  // Poor dry slopes well above the water.
  bilberry: {
    onLand: 0.22, shape: bilberry, strength: ({ snowCover }) => 1.1 - snowCover * 0.7, dense: 6.5, patch: [6, 0.18], scale: [0.75, 1.3], until: 30,
    likes: ({ wet, away }) => below(0.03, 0.14, wet) * above(3.5, 7, away),
  },
  sorrel: {
    shape: sorrel, strength: ({ herbs }) => herbs * 1.1, dense: 6, patch: [4, 0.12], scale: [0.8, 1.3], until: 22, smothered: 0.045,
    likes: ({ wet, light }) => above(0.04, 0.25, wet) * below(0.6, 0.85, wet) * below(0.25, 0.5, light),
  },
  // Rich ground that floods bring, in the light.
  nettle: {
    shape: nettle, strength: ({ herbs }) => herbs * 1.25 - 0.2, dense: 2.6, patch: [6, 0.2], scale: [0.65, 1.2], until: 42, inMeadow: true,
    likes: ({ wet, light, away }) => above(0.2, 0.4, wet) * below(0.75, 0.95, wet) * above(0.3, 0.6, light) * above(0.4, 1.2, away),
  },
  // Springs and fens. It comes up when the flowers of the forest are over.
  horsetail: {
    shape: horsetail, strength: ({ herbs, flowers }) => (herbs - 0.15 - flowers * 0.4) * 1.25, dense: 3.4, patch: [5, 0.12], scale: [0.75, 1.2], until: 32,
    likes: ({ wet, light }) => above(0.55, 0.8, wet) * (0.4 + 0.6 * light),
  },
  lily: {
    onLand: 0.6, shape: lily, strength: ({ herbs }) => herbs * 1.3 - 0.25, dense: 5.5, patch: [6, 0.26], scale: [0.8, 1.25], until: 28,
    likes: ({ wet, light, away }) => below(0.2, 0.4, wet) * below(0.3, 0.6, light) * above(1.5, 3, away),
  },
}

const acceptOf = ({ patch: [apart, from], likes, inMeadow = false, smothered = Infinity }: Plan, seed: number): Accept => (x, distance, random) => {
  // From the cheapest question to the dearest.
  const here = smoothstep(REGIONS.none, REGIONS.all, fbm2(x / REGIONS.long + seed * 5.3, distance / REGIONS.long + seed * 3.1, 2))
  if (here <= 0 || (!inMeadow && meadowWeight(x) > 0.3)) return false
  const patch = smoothstep(from, from + EDGE, fbm2(x / apart + seed * 17.3, distance / apart - seed * 9.7, 2) - REGIONS.less * (1 - here))
  if (patch <= 0) return false
  return patch * likes(nicheAt(x, distance)) > random() && (smothered === Infinity || litterDepth(x, zAt(x, distance)) < smothered)
}

/** Small plants of the forest floor that stand in patches. `amount` 1 is the density for the best quality. */
export const undergrowth = (amount: number): readonly Kind[] => (Object.keys(PLANS) as UndergrowthName[]).map((name, n): Kind => {
  const { shape, strength, dense, scale, until, hasPictures, onLand } = PLANS[name]
  return { key: name, shape, strength, scale, until, hasPictures, onLand, tries: dense * amount * 2 * REACH, seed: FIRST_SEED + n, reach: REACH, accept: acceptOf(PLANS[name], FIRST_SEED + n) }
})
