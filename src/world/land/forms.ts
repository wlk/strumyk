import { constants } from '../../core/constants'
import { clamp01, lerp, shareAlong, smoothstep } from '../../core/math'
import { fbm2, noise2 } from '../../core/noise'
import { between, createRandom } from '../../core/random'
import type { Spot } from '../site'
import { areaAround, isIn, type Area } from '../spots/way'

/** A round or long hill, or below zero a basin: its height and how far it reaches along its two axes, metres. */
interface Knoll { readonly x: number; readonly z: number; readonly height: number; readonly reach: readonly [long: number, short: number]; readonly yaw?: number; /** 1 for a soft swell, more for a mound with steep sides and a flat top. */ readonly steep?: number }
/** Something long that is cut into the land: how deep, and how far to both sides, metres. */
interface Cut { readonly line: readonly Spot[]; readonly deep: number; readonly half: number; /** 1 for a gully with a round bed, more for a lane between two banks. */ readonly square: number }
/** A round part of the land in which the ground is different, with a soft border. */
interface Region { readonly x: number; readonly z: number; readonly reach: number }

/**
 * Low humps, one beside the other, as the wind heaps up sand. `reach` in metres; `height` as a share of that, which decides how steep they are;
 * `apart`: how far their middles are from each other, as a share of both reaches: humps on top of each other became one pointed cone.
 */
const HUMPS = { reach: [2.8, 5.8], height: [0.2, 0.36], apart: 0.72, tries: 14 } as const
const humps = (seed: number, x: number, z: number, wide: number, deep: number, count: number): readonly Knoll[] => {
  const random = createRandom(seed)
  const all: Knoll[] = []
  for (let tries = 0; tries < count * HUMPS.tries && all.length < count; tries++) {
    const long = between(random, ...HUMPS.reach)
    const [hx, hz] = [x + between(random, -wide, wide), z + between(random, -deep, deep)]
    const hump: Knoll = { x: hx, z: hz, height: long * between(random, ...HUMPS.height), reach: [long, long * between(random, 0.65, 0.95)], yaw: random() * Math.PI }
    if (all.every((other) => Math.hypot(other.x - hx, other.z - hz) > HUMPS.apart * (long + other.reach[0]))) all.push(hump)
  }
  return all
}

/** From upstream to downstream. -z is the left bank, +z the right one. */
export const KNOLLS: readonly Knoll[] = [
  ...humps(101, -398, 29, 34, 11, 34),
  { x: -118, z: -36, height: 5.5, reach: [17, 12], yaw: 0.4 },
  { x: -204, z: 33, height: -2.1, reach: [15, 10], steep: 1.6 },
  { x: -66, z: 36, height: 5, reach: [15, 11], yaw: -0.5 },
  { x: 139, z: -33, height: 5.6, reach: [16, 12], yaw: 0.2 },
  { x: 226, z: 33, height: 5.2, reach: [21, 14], yaw: 0.15 },
  { x: 222, z: -40, height: 3.4, reach: [24, 12], yaw: -0.2 },
  { x: 398, z: -33, height: 6.2, reach: [15, 11], yaw: 0.3, steep: 1.5 },
  // Three mounds that people heaped up long ago.
  { x: 538, z: 29, height: 2.9, reach: [7.6, 7.6], steep: 2 }, { x: 551, z: 35, height: 3.3, reach: [8.4, 8.4], steep: 2 }, { x: 549, z: 21.5, height: 2.2, reach: [6.4, 6.4], steep: 2 },
  ...humps(102, 588, -30, 28, 10, 26),
  // The bluff above the lake.
  { x: 628, z: 30, height: 6.4, reach: [19, 12], yaw: 0.1, steep: 1.7 },
]

/** Carts and rain have worn this lane into the ground, and it is still walked on. */
export const HOLLOW_WAY: readonly Spot[] = [[-6, -40], [14, -32], [36, -34], [58, -27], [84, -31]]

export const CUTS: readonly Cut[] = [
  { line: [[-326, -44], [-320, -35], [-323, -26], [-317, -16]], deep: 2.4, half: 5.5, square: 1 },
  { line: [[-14, -47], [-24, -38], [-21, -28], [-29, -18], [-31, -12]], deep: 3, half: 6.2, square: 1 },
  { line: HOLLOW_WAY, deep: 1.5, half: 2.6, square: 2.4 },
  { line: [[121, 47], [128, 37], [124, 27], [129, 18]], deep: 2.5, half: 5.4, square: 1 },
  { line: [[438, -17], [452, -29], [476, -34], [497, -28], [510, -17]], deep: 1.5, half: 5, square: 1.8 },
]

/** The stream once ran here and has levelled the ground, so high above its bed today, metres. The slopes keep back. */
export const PLAINS: readonly (Region & { readonly height: number })[] = [constants({ x: 474, z: -29, reach: 50, height: 2.3 })]

/** Rock lies close below the ground here: the slope goes down in steps. */
export const LEDGES: readonly (Region & { readonly step: number })[] = [
  constants({ x: -297, z: 27, reach: 26, step: 1.9 }), constants({ x: 288, z: -31, reach: 24, step: 1.7 }),
]

/**
 * People dug the sand and the clay for the walls of the mill out of the slope here. The floor is level, the wall stands behind it, and
 * a way so many metres wide to both sides leads out to the valley. A `wall` that is less deep than two metres gets pleats from the net.
 */
export const SAND_PIT = constants({ x: 351, z: 27, reach: [12.5, 10], floor: 1.6, wall: 2.5, way: 4.2 })

/** A knoll is gone at this many times its reach. */
const FADED = 1.75
const knollAt = ({ x: x0, z: z0, height, reach: [long, short], yaw = 0, steep = 1 }: Knoll, x: number, z: number): number => {
  const [dx, dz, most] = [x - x0, z - z0, Math.max(long, short) * FADED]
  if (Math.abs(dx) > most || Math.abs(dz) > most) return 0
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)]
  const away = Math.hypot((dx * c + dz * s) / long, (dz * c - dx * s) / short) * (1 + 0.14 * noise2(x * 0.11 + x0, z * 0.11))
  return away >= 1.5 ? 0 : height * (1 - smoothstep(0, 1, away / 1.5) ** steep) ** steep
}

/** Ends of a cut run out into the land over this share of its length. */
const RUN_OUT = 0.14

const cutAt = ({ line, deep, half, square }: Cut, x: number, z: number): number => {
  let [nearest, along] = [Infinity, 0]
  for (let n = 1; n < line.length; n++) {
    const [[ax, az], [bx, bz]] = [line[n - 1]!, line[n]!]
    const t = shareAlong(ax, az, bx, bz, x, z)
    const away = Math.hypot(x - lerp(ax, bx, t), z - lerp(az, bz, t))
    if (away < nearest) [nearest, along] = [away, (n - 1 + t) / (line.length - 1)]
  }
  const side = nearest / (half * (1 + 0.2 * noise2(x * 0.23, z * 0.23)))
  if (side >= 1) return 0
  return deep * (1 - side ** (2 * square)) ** 1.3 * smoothstep(0, RUN_OUT, along) * (1 - smoothstep(1 - RUN_OUT, 1, along))
}

const shareOf = ({ x: x0, z: z0, reach }: Region, x: number, z: number): number => {
  const away = Math.hypot(x - x0, z - z0) / reach
  return away >= 1 ? 0 : 1 - smoothstep(0.45, 1, away)
}

/** This much of the height of a step is its steep front, the rest of it is spread over its nearly level tread. */
const FRONT = 0.3
const stepped = (height: number, step: number, ragged: number): number => {
  const at = height / step + ragged
  const whole = Math.floor(at)
  const part = at - whole
  return (whole + (part < FRONT ? smoothstep(0, FRONT, part) * 0.86 : 0.86 + (0.14 * (part - FRONT)) / (1 - FRONT)) - ragged) * step
}

/** 0 on the floor of the sand pit, 1 at the foot of its wall, more behind it. Infinity elsewhere. */
export const fromSandPit = (x: number, z: number): number =>
  (Math.abs(x - SAND_PIT.x) > SAND_PIT.reach[0] * 1.5 || z < 0 ? Infinity : Math.hypot((x - SAND_PIT.x) / SAND_PIT.reach[0], (z - SAND_PIT.z) / SAND_PIT.reach[1]))

/** Height of the floor of the sand pit above the bed of the stream, or the land where it is lower. */
const pitted = (x: number, z: number, height: number, level: number): number => {
  const [dx, dz] = [(x - SAND_PIT.x) / SAND_PIT.reach[0], (z - SAND_PIT.z) / SAND_PIT.reach[1]]
  if (z < 0 || Math.abs(dx) > 1.3 || dz > 1.3) return height
  const way = dz < 0 ? Math.abs(x - SAND_PIT.x + 1.6 * noise2(z * 0.17, 3)) / SAND_PIT.way : Infinity
  const away = Math.min(Math.hypot(dx, dz), way) * (1 + 0.13 * noise2(x * 0.31, z * 0.31))
  if (away >= 1.2) return height
  const floor = Math.min(height, level + SAND_PIT.floor + fbm2(x * 0.3, z * 0.3, 2) * 0.5)
  return lerp(floor, height, smoothstep(1 - (SAND_PIT.wall * 0.5) / SAND_PIT.reach[1], 1 + (SAND_PIT.wall * 0.5) / SAND_PIT.reach[1], away))
}

/** What can matter in a stretch of the land of this length, metres: heights are asked for a million times. */
const STRETCH = 16
const reachesTo = (n: number, from: number, to: number): boolean => from < (n + 1) * STRETCH && to > n * STRETCH
const lineArea = CUTS.map(({ line, half }) => areaAround(line, half * 1.2))
interface Forms { readonly knolls: readonly Knoll[]; readonly cuts: readonly (readonly [Cut, Area])[]; readonly ledges: typeof LEDGES; readonly plains: typeof PLAINS }
const stretches = new Map<number, Forms>()
const formsAt = (x: number): Forms => {
  const n = Math.floor(x / STRETCH)
  const known = stretches.get(n)
  if (known) return known
  const found: Forms = {
    knolls: KNOLLS.filter(({ x: middle, reach }) => reachesTo(n, middle - Math.max(...reach) * FADED, middle + Math.max(...reach) * FADED)),
    cuts: CUTS.map((cut, i) => [cut, lineArea[i]!] as const).filter(([, { minX, maxX }]) => reachesTo(n, minX, maxX)),
    ledges: LEDGES.filter(({ x: middle, reach }) => reachesTo(n, middle - reach, middle + reach)),
    plains: PLAINS.filter(({ x: middle, reach }) => reachesTo(n, middle - reach, middle + reach)),
  }
  stretches.set(n, found)
  return found
}

/** The land with everything that rain, rivers and people made of it. `height` and `level`: land and bed of the stream there. */
export const formed = (x: number, z: number, height: number, level: number): number => {
  const { knolls, cuts, ledges, plains } = formsAt(x)
  let raised = height
  for (const plain of plains) raised = lerp(raised, level + plain.height + noise2(x * 0.09, z * 0.09) * 0.25, shareOf(plain, x, z))
  for (const knoll of knolls) raised += knollAt(knoll, x, z)
  for (const [cut, area] of cuts) if (isIn(area, x, z)) raised -= cutAt(cut, x, z)
  const ledged = ledges.reduce((sum, region) => {
    const share = shareOf(region, x, z)
    return share === 0 ? sum : lerp(sum, level + stepped(sum - level, region.step, noise2(x * 0.07, z * 0.07) * 0.5), clamp01(share * 1.4))
  }, raised)
  return pitted(x, z, ledged, level)
}
