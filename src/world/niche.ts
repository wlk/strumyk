import { clamp01, smoothstep } from '../core/math'
import { fbm2 } from '../core/noise'
import { bedHeight, fenWeight, halfWidth, openWeight, zAt } from './stream'
import { terrainHeight, terrainNormal } from './terrain'

/** What a place offers to plants. The numbers hold everywhere, close to the water as well as far up a slope. */
export interface Niche {
  /** Metres to the edge of the water. */
  readonly away: number
  /** 0 on dry ground, 1 where the roots stand in water. */
  readonly wet: number
  /** Rise per run. */
  readonly steep: number
  /** 0 below closed crowns, 1 where nothing keeps the sun off. */
  readonly light: number
}

/** What plants like: 0 at `from` and less, 1 at `to` and more, or the other way round. */
export const above = (from: number, to: number, value: number): number => smoothstep(from, to, value)
export const below = (from: number, to: number, value: number): number => 1 - smoothstep(from, to, value)

/** The water of the stream stands about this high above the middle of its bed, metres. */
const WATER = 0.12
/** With every further rise of so many metres above the water the ground is only a third as wet. */
const DRAINS = 0.6
/** A fen is wet up to this far from the stream, metres. */
const FEN = { all: 5, none: 13 } as const
/** Glades in the forest: the upper and the lower end of the noise that makes them. */
const GLADE = { from: -0.14, full: -0.28 } as const

/** How open the roof of the forest is. In small glades no trees grow, see `seedling` in woods.ts: the noise is the same. */
export const lightAt = (x: number, z: number): number =>
  Math.max(clamp01(openWeight(x)), smoothstep(-GLADE.from, -GLADE.full, -fbm2(x * 0.09, z * 0.09, 2)))

/** `distance` is the one from the middle of the stream, + is the right bank. */
export const nicheAt = (x: number, distance: number): Niche => {
  const z = zAt(x, distance)
  const far = Math.abs(distance)
  const overWater = terrainHeight(x, z) - bedHeight(x) - WATER
  const upright = terrainNormal(x, z)[1]
  return {
    away: far - halfWidth(x),
    wet: Math.max(Math.exp(-Math.max(0, overWater) / DRAINS), fenWeight(x) * (1 - smoothstep(FEN.all, FEN.none, far))),
    steep: Math.sqrt(Math.max(0, 1 - upright * upright)) / Math.max(0.05, upright),
    light: lightAt(x, z),
  }
}
