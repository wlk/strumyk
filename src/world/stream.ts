import { fbm2, noise2 } from '../core/noise'
import { clamp, clamp01, lerp, smoothstep } from '../core/math'
import { characterAt, type Character } from './places'

/**
 * World axes: +x runs downstream, z is lateral, y is up, units are metres.
 * The stream comes out between rocks at SOURCE_X and ends in a lake; see places.ts for what lies between.
 */
export const WORLD = {
  /** Extent of the water grid. */
  minX: -480, maxX: 672, halfZ: 14, cell: 0.1,
  /** Where the player may walk along the stream; to its sides see land/range.ts. */
  playMinX: -474, playMaxX: 660,
  /** So far from the stream, metres, everything follows its bends. Beyond that the land begins. */
  valley: 12,
  /** Extent of the visible ground. */
  farMinX: -560, farMaxX: 760, farHalfZ: 142,
} as const

/** Here the water comes out of the ground. */
export const SOURCE_X = -465

const alongStream = (key: keyof Character) => {
  const step = 0.25
  const from = WORLD.farMinX - 6
  const table = Float64Array.from({ length: Math.round((WORLD.farMaxX + 6 - from) / step) + 1 }, (_, i) => characterAt(key, from + i * step))
  return (x: number): number => {
    const f = clamp((x - from) / step, 0, table.length - 1.001)
    const i = Math.floor(f)
    return lerp(table[i]!, table[i + 1]!, f - i)
  }
}

/** 1 in the ravine (location 1), 0 on the floodplain (location 2). */
export const ravineWeight = alongStream('ravine')
/** 1 between rock walls. */
export const gorgeWeight = alongStream('gorge')
export const openWeight = alongStream('open')
export const meadowWeight = alongStream('meadow')
export const fenWeight = alongStream('fen')
export const treeDensity = alongStream('trees')
const widening = alongStream('wider')
const raising = alongStream('banks')
/** 1 where the stream widens into a pond or lake. */
export const pondWeight = (x: number): number => clamp01(widening(x) / 3.4)

interface Fall { readonly x: number; readonly drop: number; /** Pool washed out below it. */ readonly pool: number; readonly reach: number }
const fall = (x: number, drop: number, pool = 0.14, reach = 0.55): Fall => ({ x, drop, pool, reach })
/** Rock steps: the stream falls over them. */
export const FALLS: readonly Fall[] = [
  fall(SOURCE_X + 1.5, 0.34, 0.12, 0.4), fall(-452, 0.3),
  fall(-326, 0.4), fall(-317.5, 0.5, 0.2, 0.7), fall(-298, 1.55, 0.55, 1.9), fall(-287, 0.45), fall(-270.5, 0.5, 0.2, 0.7),
  fall(-52, 0.42), fall(-43, 0.3), fall(-34, 0.38), fall(-25.5, 0.28), fall(-17, 0.32), fall(-8.5, 0.24),
  fall(362, 0.26), fall(379, 0.34), fall(393, 0.22), fall(411, 0.38), fall(424, 0.24),
]
/** Steps between those near the spring. There were too many of them, one after the other, and the stream has worn these down. */
const WORN_DOWN: readonly Fall[] = [fall(-458.5, 0.22), fall(-445.5, 0.2), fall(-309, 0.42), fall(-279, 0.36), fall(-261, 0.34)]
const FALL_LENGTH = 0.17
/** Beside the water a step is worn down to a slope this long. */
const FALL_BESIDE = 2.6

interface Hollow { readonly from: number; readonly deepFrom: number; readonly deepTo: number; readonly to: number; readonly depth: number }
const HOLLOWS: readonly Hollow[] = [
  { from: -238, deepFrom: -224, deepTo: -176, to: -170.5, depth: 0.3 },
  { from: 116, deepFrom: 127, deepTo: 137, to: 149, depth: 0.55 },
  { from: 600, deepFrom: 618, deepTo: 646, to: 663, depth: 0.85 },
]

/** Something that lies across the bed and holds the water back; with a gap in the middle it lets it through. */
interface Bar { readonly x: number; readonly height: number; readonly half: number; readonly gap: number; readonly reach: number }
export const BEAVER_DAM: Bar = { x: -168, height: 0.72, half: 0.75, gap: 0, reach: 6.2 }
export const WEIR: Bar = { x: 302, height: 0.5, half: 0.3, gap: 0.36, reach: 3 }
export const BARS: readonly Bar[] = [BEAVER_DAM, WEIR]

/** Height of dams and weirs above the bed. A plain loop: it is asked for with every height of the ground, and nearly everywhere there is none. */
export const barHeight = (x: number, distance: number): number => {
  let sum = 0
  for (const bar of BARS) {
    const t = Math.abs(x - bar.x) / bar.half
    if (t < 1.6) sum += barAt(bar, t, distance)
  }
  return sum
}
const barAt = ({ x: at, height, gap, reach }: Bar, t: number, distance: number): number => {
  const a = Math.abs(distance)
  // The top is uneven: the water finds its own places to run over.
  const uneven = 1 + 0.07 * noise2(distance * 1.7, at)
  return height * uneven * (1 - smoothstep(0.35, 1.6, t)) * (gap > 0 ? smoothstep(gap, gap + 0.14, a) : 1) * (1 - smoothstep(reach, reach + 1.5, a))
}

interface Island { readonly x: number; readonly distance: number; readonly length: number; readonly width: number }
export const ISLANDS: readonly Island[] = [
  { x: 452, distance: 0.2, length: 13, width: 1.25 }, { x: 468, distance: -0.5, length: 9, width: 0.9 }, { x: 483, distance: 0.4, length: 16, width: 1.4 },
  { x: 497, distance: -0.9, length: 7, width: 0.7 }, { x: 507, distance: 0.1, length: 11, width: 1.1 }, { x: 634, distance: 3.2, length: 10, width: 2.4 },
  // The mound below the lodge of the beavers.
  { x: -205, distance: -1.4, length: 4.2, width: 2.05 },
]
const ISLAND_HEIGHT = 0.5
/** Height of the islands above the bed: flat on top, with a rounded shore. A plain loop, like for the bars. */
export const islandHeight = (x: number, distance: number): number => {
  let most = 0
  for (const island of ISLANDS) {
    const along = (x - island.x) / (island.length / 2)
    if (Math.abs(along) < 1.2) most = Math.max(most, islandAt(island, along, x, distance))
  }
  return most
}
const islandAt = (island: Island, along: number, x: number, distance: number): number => {
  const r = Math.hypot(along, (distance - island.distance) / island.width) + 0.12 * noise2(x * 0.9, distance * 0.9)
  return (ISLAND_HEIGHT + (island.width > 2 ? 0.75 : 0)) * (1 - smoothstep(0.62, 1.08, r))
}

const rawCenter = (x: number): number => {
  const ravine = 1.9 * Math.sin(x * 0.27 + 0.4) + 0.45 * Math.sin(x * 0.61 + 2)
  const meander = 3.1 * Math.sin((x - 50) * 0.235) + 0.5 * Math.sin(x * 0.53)
  const inside = lerp(meander, ravine, ravineWeight(x))
  // Below the lake the stream bends away behind the hills.
  const past = Math.max(0, x - WORLD.maxX + 2)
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

export const halfWidth = (x: number): number => {
  const wider = widening(x)
  const usual = lerp(0.95 + 0.28 * noise2(x * 0.21, 4), 0.66 + 0.14 * noise2(x * 0.33, 8), ravineWeight(x)) + wider + (wider > 0.6 ? 0.9 * noise2(x * 0.16, 12) * pondWeight(x) : 0)
  // At the source it is a trickle, above there is nothing.
  return Math.max(0.12, usual * lerp(0.35, 1, smoothstep(SOURCE_X - 0.5, SOURCE_X + 14, x)))
}

export const bankHeight = (x: number): number =>
  Math.max(0.1, lerp(0.22 + 0.05 * noise2(x * 0.17, 21), 0.95 + 0.2 * noise2(x * 0.19, 33), ravineWeight(x)) + raising(x))

/** 1 on the outside of a bend, where water undercuts the bank; 0 on the inside. */
export const outerBank = (x: number, side: number): number => clamp01(0.32 - lookup(bends, x) * side * 6)

/** The bed is hollow: its middle lies this much below the edges, metres. */
export const BED_HOLLOW = 0.035

const fallsAt = (x: number, length: number, falls = FALLS): number => falls.reduce((sum, { x: at, drop, pool, reach }) => {
  const t = (x - at - 0.25 - reach) / reach
  return sum + drop * (1 - smoothstep(at - length, at + length, x)) - (Math.abs(t) < 4 ? pool * Math.exp(-t * t) : 0)
}, 0)
const hollowAt = (x: number): number => HOLLOWS.reduce((sum, h) => sum + h.depth * smoothstep(h.from, h.deepFrom, x) * (1 - smoothstep(h.deepTo, h.to, x)), 0)

/** Slope of the bed added up from the upper end. */
const slopeSum = (() => {
  const fallOf = alongStream('slope')
  const beds = new Float64Array(COUNT)
  for (let i = 1; i < COUNT; i++) beds[i] = beds[i - 1]! - fallOf(MIN + i * STEP) * STEP
  // Zero is the bed at x = 50, between the two photo locations.
  const zero = lookup(beds, 50) + FALLS.reduce((sum, { x, drop }) => (x > 50 ? sum + drop : sum), 0)
  return (x: number): number => lookup(beds, x) - zero
})()

/** Tables: these heights are asked for millions of times. */
const tabled = (f: (x: number) => number, step: number) => {
  const table = Float64Array.from({ length: Math.round((WORLD.farMaxX + 5 - MIN) / step) + 1 }, (_, i) => f(MIN + i * step))
  return (x: number): number => {
    const at = clamp((x - MIN) / step, 0, table.length - 1.001)
    const i = Math.floor(at)
    return lerp(table[i]!, table[i + 1]!, at - i)
  }
}

/** Height of the stream bed along the centre line. */
export const bedHeight = tabled(
  // Riffles and shallow pools, never deep enough to act as a dam.
  (x) => slopeSum(x) + 0.022 * fbm2(x * 0.45, 77, 3) + fallsAt(x, FALL_LENGTH) - hollowAt(x) + barHeight(x, 0), 0.05,
)

/** The same for the ground beside the water, where steps are worn down and nothing holds the water back. */
export const valleyHeight = tabled((x) => slopeSum(x) + 0.022 * fbm2(x * 0.45, 77, 3) + fallsAt(x, FALL_BESIDE) - hollowAt(x), 0.25)

/** How much higher bed and valley were before those steps were worn down, metres. */
export const wornDown = {
  bed: (x: number): number => fallsAt(x, FALL_LENGTH, WORN_DOWN),
  valley: (x: number): number => fallsAt(x, FALL_BESIDE, WORN_DOWN),
} as const

/** Where the valley is wider: how much, and where that begins, is reached, ends. Metres. */
interface Clearing { readonly side: 1 | -1; readonly from: number; readonly wide: number; readonly narrow: number; readonly to: number; readonly room: number }
const CLEARINGS: readonly Clearing[] = [
  // Around the ruins, see site.ts.
  { side: 1, from: 82, wide: 87, narrow: 98, to: 105, room: 6.5 },
  // The places of the photos 3, 7, 6 and 8, see spots/places.ts.
  { side: 1, from: 151, wide: 155, narrow: 168, to: 173, room: 6 },
  { side: 1, from: 263, wide: 268, narrow: 290, to: 295, room: 9 },
  { side: -1, from: 551, wide: 556, narrow: 571, to: 576, room: 4 },
  { side: 1, from: 579, wide: 583, narrow: 598, to: 602, room: 3 },
]
/** Further from the axis of the world the clearings do not reach, metres. */
const OUTERMOST = 21.5

const widthAt = (x: number, side: number): number => {
  const room = CLEARINGS.reduce((most, c) => (c.side * side > 0 && x > c.from && x < c.to
    ? Math.max(most, c.room * smoothstep(c.from, c.wide, x) * (1 - smoothstep(c.narrow, c.to, x))) : most), 0)
  if (room === 0) return WORLD.valley
  const m = centerSlope(x)
  return Math.max(WORLD.valley, Math.min(WORLD.valley + room, (OUTERMOST - side * centerZ(x)) / Math.sqrt(1 + m * m)))
}
const [leftWidth, rightWidth] = [tabled((x) => widthAt(x, -1), 0.25), tabled((x) => widthAt(x, 1), 0.25)]

/** How far from the stream the valley reaches, to the left (side -1) or to the right (side 1): what lies in it was laid out along the stream. Beyond it begins the land, see land/. */
export const valleyWidth = (x: number, side: number): number => (side > 0 ? rightWidth(x) : leftWidth(x))
