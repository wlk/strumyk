import { lerp, smoothstep } from '../core/math'
import { noise2 } from '../core/noise'
import type { Spot } from './site'
import { bedHeight, halfWidth, pondWeight, streamDistance, zAt } from './stream'
import { wallowAt } from './wallow'

/**
 * A stretch of bank where the mud is deep. Slow water drops what it carries on the inner side of a bend and along the shore of
 * a pond. All metres: the middle and half of the length along the stream, on the right (1) or the left bank (-1), where it
 * begins beside the bed and how far it goes from there, and how high the water usually stands above the bed.
 */
export interface Mire { readonly x: number; readonly half: number; readonly side: 1 | -1; readonly from: number; readonly reach: number; readonly level: number }

/**
 * Few on purpose, and chosen by hand: mud everywhere would be a nuisance, and here it buries no tree, no boulder and nothing
 * of the places that were built after the photos.
 */
export const MIRES: readonly Mire[] = [
  // Between the mosses of the fen.
  { x: -418, half: 4, side: 1, from: 0.1, reach: 1.3, level: 0.032 },
  { x: -377, half: 4, side: -1, from: 0.1, reach: 1.5, level: 0.033 },
  // The shore of the pond that the beavers hold back.
  { x: -196, half: 5, side: 1, from: 1, reach: 1.2, level: 0.885 },
  // Bends of the floodplain, and where the pond runs out.
  { x: 55.5, half: 3.6, side: -1, from: 0.05, reach: 1.3, level: 0.012 },
  { x: 82.5, half: 4, side: -1, from: 0.1, reach: 1.7, level: 0.026 },
  { x: 150.2, half: 4.5, side: 1, from: 0.1, reach: 2, level: 0.018 },
  // Where deer come through the meadow to drink.
  { x: 230.4, half: 4.5, side: 1, from: 0.1, reach: 1.8, level: 0.022 },
  { x: 488, half: 4, side: -1, from: -0.4, reach: 1.9, level: -0.009 },
  { x: 538, half: 4.5, side: -1, from: 0.05, reach: 1.8, level: 0.007 },
  // The lake.
  { x: 633.5, half: 4.5, side: -1, from: 0.55, reach: 1.2, level: 0.79 },
]

/** The edge is ragged: it lies between this share of the way to the rim, and the rim. */
const RAGGED = 0.32
/** From here to there it gets shallow toward the rim, as a share of the way. */
const SHALLOW = [0.66, 1] as const
/** Mud goes on below the water, metres. */
const BELOW_WATER = 0.7
/**
 * The mud is as flat as the water that left it: this much above its usual level beside it, so much more at the rim, and lumps
 * and hollows where feet and paws have been. `begins`: over this way the bank turns into it. Metres.
 */
const SHELF = { above: 0.02, rim: 0.055, lumps: 0.022, lump: 0.34, begins: 0.3 } as const

interface Found { readonly mire: Mire; /** From where it begins, away from the stream, metres. */ readonly beyond: number; readonly deep: number }

const find = (x: number, z: number): Found | null => {
  const mire = MIRES.find(({ x: middle, half }) => Math.abs(x - middle) < half)
  if (!mire) return null
  const beyond = streamDistance(x, z) * mire.side - halfWidth(x) - mire.from
  if (beyond < -BELOW_WATER || beyond >= mire.reach) return null
  const ragged = RAGGED * (0.5 + 0.5 * noise2(x * 1.15 + 3, z * 1.15) * 0.7 + 0.5 * noise2(x * 3.7, z * 3.7 + 8) * 0.3)
  const out = Math.hypot((x - mire.x) / mire.half, Math.max(0, beyond) / mire.reach) + ragged
  return { mire, beyond, deep: (1 - smoothstep(...SHALLOW, out)) * smoothstep(-BELOW_WATER, -BELOW_WATER / 2, beyond) }
}

/** A place in the mud: so far along the stream, and so far from where it begins beside the bed, away from the stream. Metres. */
export const spotIn = ({ side, from }: Mire, x: number, beyond: number): Spot => [x, zAt(x, side * (halfWidth(x) + from + beyond))]

/** How deep the mud is: 1 in the middle of such a place and of a wallow, 0 everywhere else. */
export const mireAt = (x: number, z: number): number => Math.max(find(x, z)?.deep ?? 0, wallowAt(x, z))

/** The gravel of the stream goes on for so far beyond its bed, metres. */
const GRAVEL = 0.3
/**
 * How soft the ground is that lies under water: 0 for the gravel of the stream, 1 for the mud of a pond, for deep mud, and for soil
 * that is flooded.
 */
export const softBed = (x: number, z: number): number =>
  (Math.abs(streamDistance(x, z)) > halfWidth(x) + GRAVEL ? 1 : Math.max(pondWeight(x), mireAt(x, z)))

/** The bank there has no edge: it is worn down to a flat of mud a little above the water. */
export const flattened = (x: number, z: number, ground: number): number => {
  const found = find(x, z)
  if (!found || found.beyond <= 0) return ground
  const { mire: { level, reach }, beyond, deep } = found
  const lumps = SHELF.lumps * noise2(x / SHELF.lump, z / SHELF.lump + 40)
  const flat = bedHeight(x) + level + SHELF.above + SHELF.rim * (beyond / reach) + lumps
  // It only takes ground away: hollows stay.
  return Math.min(ground, lerp(ground, flat, deep * smoothstep(0, SHELF.begins, beyond)))
}
