import { fbm2, noise2 } from '../core/noise'
import { clamp, clamp01, lerp, smoothstep } from '../core/math'

/**
 * World axes: +x runs downstream, z is lateral, y is up, units are metres.
 * From the top: gorge with small waterfalls, location 1 (ravine, sandy bed), location 2
 * (floodplain), pond. The two locations follow the photos, the ends are invented.
 */
export const WORLD = {
  /** Extent of the water grid. */
  minX: -70, maxX: 180, halfZ: 14, cell: 0.1,
  /** Where the player may walk, and how far from the stream. */
  playMinX: -60, playMaxX: 167, corridor: 12,
  /** Extent of the visible ground. */
  farMinX: -125, farMaxX: 235, farHalfZ: 72,
} as const

/** 1 in the ravine (location 1), 0 on the floodplain (location 2). */
export const ravineWeight = (x: number): number => 1 - smoothstep(38, 54, x)
/** 1 in the steep gorge above location 1. */
export const gorgeWeight = (x: number): number => 1 - smoothstep(-16, 0, x)
/** 1 where the stream widens into the pond below location 2. */
export const pondWeight = (x: number): number => smoothstep(108, 122, x) * (1 - smoothstep(142, 154, x))

/** Rock steps in the gorge: the stream falls over them. */
const FALLS: readonly { readonly x: number; readonly drop: number }[] = [
  { x: -8.5, drop: 0.24 }, { x: -17, drop: 0.32 }, { x: -25.5, drop: 0.28 }, { x: -34, drop: 0.38 }, { x: -43, drop: 0.3 }, { x: -52, drop: 0.42 },
]
const FALL_LENGTH = 0.17
/** Hollow washed out below every fall. */
const HOLLOW = { depth: 0.14, behind: 0.8, length: 0.55 } as const
const POND_DEPTH = 0.55

const rawCenter = (x: number): number => {
  const ravine = 1.9 * Math.sin(x * 0.27 + 0.4) + 0.45 * Math.sin(x * 0.61 + 2)
  const meander = 3.1 * Math.sin((x - 50) * 0.235) + 0.5 * Math.sin(x * 0.53)
  const inside = lerp(meander, ravine, ravineWeight(x))
  // Outside the walkable part the stream bends away behind the hills.
  const past = Math.max(0, WORLD.minX + 2 - x) + Math.max(0, x - WORLD.maxX + 2)
  return inside + past * past * 0.01
}

const STEP = 0.1
const MIN = WORLD.farMinX - 5
const COUNT = Math.round((WORLD.farMaxX + 5 - MIN) / STEP) + 1
const centers = Float64Array.from({ length: COUNT }, (_, i) => rawCenter(MIN + i * STEP))
const slopes = centers.map((_, i) => (centers[Math.min(i + 1, COUNT - 1)]! - centers[Math.max(i - 1, 0)]!) / (2 * STEP))
const bends = slopes.map((_, i) => (slopes[Math.min(i + 5, COUNT - 1)]! - slopes[Math.max(i - 5, 0)]!) / (10 * STEP))

const lookup = (table: Float64Array, x: number): number => {
  const f = clamp((x - MIN) / STEP, 0, COUNT - 1.001)
  const i = Math.floor(f)
  return lerp(table[i]!, table[i + 1]!, f - i)
}

export const centerZ = (x: number): number => lookup(centers, x)
export const centerSlope = (x: number): number => lookup(slopes, x)

/** Signed distance from the stream centre line, positive toward +z. */
export const streamDistance = (x: number, z: number): number => {
  const m = centerSlope(x)
  return (z - centerZ(x)) / Math.sqrt(1 + m * m)
}

export const zAt = (x: number, distance: number): number => {
  const m = centerSlope(x)
  return centerZ(x) + distance * Math.sqrt(1 + m * m)
}

export const halfWidth = (x: number): number =>
  lerp(0.95 + 0.28 * noise2(x * 0.21, 4), 0.66 + 0.14 * noise2(x * 0.33, 8), ravineWeight(x))
  - 0.14 * gorgeWeight(x) + (3.7 + 0.9 * noise2(x * 0.16, 12)) * pondWeight(x)

export const bankHeight = (x: number): number =>
  lerp(0.22 + 0.05 * noise2(x * 0.17, 21), 0.95 + 0.2 * noise2(x * 0.19, 33), ravineWeight(x)) + 0.25 * gorgeWeight(x)

/** 1 on the outside of a bend, where water undercuts the bank; 0 on the inside. */
export const outerBank = (x: number, side: number): number => clamp01(0.32 - lookup(bends, x) * side * 6)

/** The bed is hollow: its middle lies this much below the edges, metres. */
export const BED_HOLLOW = 0.035

const RAVINE_SLOPE = 0.022
const PLAIN_SLOPE = 0.008
const GORGE_SLOPE = 0.03

const fallsAt = (x: number): number => FALLS.reduce((sum, fall) => {
  const t = (x - fall.x - HOLLOW.behind) / HOLLOW.length
  return sum + fall.drop * (1 - smoothstep(fall.x - FALL_LENGTH, fall.x + FALL_LENGTH, x)) - HOLLOW.depth * Math.exp(-t * t)
}, 0)
const pondHollow = (x: number): number => POND_DEPTH * smoothstep(116, 127, x) * (1 - smoothstep(137, 149, x))

/** Height of the stream bed along the centre line. */
export const bedHeight = (() => {
  const beds = new Float64Array(COUNT)
  for (let i = 1; i < COUNT; i++) {
    beds[i] = beds[i - 1]! - (lerp(PLAIN_SLOPE, RAVINE_SLOPE, ravineWeight(MIN + i * STEP)) + (GORGE_SLOPE - RAVINE_SLOPE) * gorgeWeight(MIN + i * STEP)) * STEP
  }
  const zero = lookup(beds, 50)
  // Riffles and shallow pools, never deep enough to act as a dam.
  return (x: number): number => lookup(beds, x) - zero + 0.022 * fbm2(x * 0.45, 77, 3) + fallsAt(x) - pondHollow(x)
})()

/** The thickets leave room around the ruins on the right bank, see site.ts. */
const CLEARING = { from: 82, wide: 87, narrow: 98, to: 105, room: 6.5 } as const

/** How far from the stream the player gets: to the left (side -1) or to the right (side 1). */
export const corridorWidth = (x: number, side: number): number =>
  WORLD.corridor + (side > 0 ? CLEARING.room * smoothstep(CLEARING.from, CLEARING.wide, x) * (1 - smoothstep(CLEARING.narrow, CLEARING.to, x)) : 0)

export interface CorridorPoint { readonly x: number; readonly z: number; readonly limited: boolean }

/** Nearest allowed spot for the player. */
export const limitToCorridor = (x: number, z: number): CorridorPoint => {
  const cx = clamp(x, WORLD.playMinX, WORLD.playMaxX)
  const distance = streamDistance(cx, z)
  const cd = clamp(distance, -corridorWidth(cx, -1), corridorWidth(cx, 1))
  const limited = cx !== x || cd !== distance
  return { x: cx, z: cd === distance ? z : zAt(cx, cd), limited }
}
