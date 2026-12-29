import { clamp01, lerp, smoothstep, softMax } from '../core/math'
import { fbm2, noise2 } from '../core/noise'
import { between, createRandom } from '../core/random'
import { centerZ, valleyHeight, WORLD } from './stream'

/**
 * A ridge of sandstone lies across the valley between the fen and the cascades, and the stream has cut its way through it: a wall of
 * rock on both sides, and between them a floor that is many times as wide as the water. From one gate to the other, metres.
 *
 * Everything about a wall is told by x and by how far a place lies `into` the rock, measured straight across the valley.
 */
export const CANYON = { from: -408, to: -338 } as const
/** The canyon follows this share of the bends of the stream. So the water swings from one wall to the other, and there is room to walk beside it. */
const WINDING = 0.4
/** From the middle of the canyon to the foot of a wall, and by how much that differs over so many metres. The gates stand further apart, and open over a stretch. */
const FLOOR = { half: 5.9, uneven: 0.8, long: 9, gate: 1.5, opens: 12 } as const
/** How high the edge of the walls lies above the valley, and by how much that differs over so many metres. */
const HIGH = { usual: 9.8, uneven: 2.4, long: 11 } as const
/** A wall that is lower than this is a slope like any other, metres. */
const LOW = 1.4
/** A ledge this wide catches somebody who falls, metres. */
const STANDS = 0.4
/**
 * Clefts run down the walls from the edge to the floor, and between them the rock stands out in pillars. How far apart they are, how deep and
 * how wide, how far a pillar stands out in its middle, and other bumps with their length. Metres.
 */
const CLEFTS = { seed: 9301, apart: [4.5, 11], deep: [0.35, 1.25], wide: [0.2, 0.42], pillar: 0.55, bumps: 0.35, long: 2.7 } as const
/**
 * A wall has two storeys with a ledge between them, which is wide in some places and lost in others. How far the storeys lean back, how
 * wide the ledge gets, at which share of the height it runs and by how much that differs over so many metres. Both storeys are
 * steepest at their foot and `round` at their edge: the larger, the rounder.
 */
const STOREYS = { lower: 1.15, upper: 1.05, ledge: 1.25, at: 0.6, astray: 0.24, long: 8, round: 2.2 } as const
/**
 * The ridge comes down at its ends, beside the stream over the first of these stretches inside of the gates. Further away it does so
 * more slowly, from so far outside of the gates to so far inside, and all of that between two distances from the middle. Metres.
 */
const ENDS = { beside: 13, outside: 9, inside: 14, from: 8, full: 24 } as const
/** Behind the walls the ridge falls again, metres for every metre, until it is lost in the land. Its ends are ragged by so many metres. */
const RIDGE = { falls: 0.1, from: 12, ragged: 3 } as const
/** Walls lower than this throw nothing back, and from there on they do in full. Behind the edge it ends within a few steps. Metres. */
const ECHO = { low: 2, high: 7, fades: 3 } as const
/** Where the ridge comes out of the land there is no edge, metres. */
const SOFT = 1.5

/** Nothing of the ridge reaches further than this beyond the gates, metres. */
const SPREAD = ENDS.outside + RIDGE.ragged + 1
const [MIN, MAX] = [CANYON.from - SPREAD, CANYON.to + SPREAD]
export const isNearCanyon = (x: number): boolean => x > MIN && x < MAX

/** Metres from the nearer gate, below zero outside of the canyon. */
const inwardAt = (x: number): number => Math.min(x - CANYON.from, CANYON.to - x)

interface Cleft { readonly x: number; readonly deep: number; readonly wide: number }
const cleftsOf = (side: number): readonly Cleft[] => {
  const random = createRandom(CLEFTS.seed + side)
  const clefts: Cleft[] = []
  for (let x = MIN; x < MAX + CLEFTS.apart[1]; x += between(random, ...CLEFTS.apart)) clefts.push({ x, deep: between(random, ...CLEFTS.deep), wide: between(random, ...CLEFTS.wide) })
  return clefts
}
/** How far the rock stands out of an even wall there, below zero how far back it lies, metres. */
const bulgeOf = (clefts: readonly Cleft[], x: number, side: number): number => {
  const next = Math.max(1, clefts.findIndex((cleft) => cleft.x > x))
  const [a, b] = [clefts[next - 1]!, clefts[next]!]
  const across = clamp01((x - a.x) / (b.x - a.x))
  const cleft = Math.max(...[a, b].map(({ x: at, deep, wide }) => deep * Math.exp(-(((x - at) / wide) ** 2))))
  return CLEFTS.pillar * ((1 - Math.abs(2 * across - 1) ** 2.4) - 0.6) + CLEFTS.bumps * noise2(x / CLEFTS.long, side * 21 + 7) - cleft
}

/** Tables along the stream: they are asked for with every height. */
const STEP = 0.05
const COUNT = Math.round((MAX - MIN) / STEP) + 1
const along = (f: (x: number) => number): ((x: number) => number) => {
  const table = Float64Array.from({ length: COUNT }, (_, n) => f(MIN + n * STEP))
  return (x) => {
    const at = Math.min(COUNT - 1.001, Math.max(0, (x - MIN) / STEP))
    const n = Math.floor(at)
    return lerp(table[n]!, table[n + 1]!, at - n)
  }
}
const middle = along((x) => centerZ(x) * WINDING)
const wallAlong = (side: number) => {
  const clefts = cleftsOf(side)
  const half = (x: number): number => FLOOR.half + FLOOR.uneven * noise2(x / FLOOR.long, side * 7 + 90) + FLOOR.gate * (1 - smoothstep(0, FLOOR.opens, inwardAt(x)))
  return {
    /** Where the wall begins, as if it were even, and then with everything that stands out of it. */
    line: along((x) => centerZ(x) * WINDING + side * half(x)),
    bulge: along((x) => bulgeOf(clefts, x, side)),
    high: along((x) => HIGH.usual + HIGH.uneven * noise2(x / HIGH.long, side * 3 + 50)),
    /** At which share of the height the ledge runs, and how wide it is. */
    at: along((x) => STOREYS.at + STOREYS.astray * noise2(x / STOREYS.long, side * 13 + 70)),
    ledge: along((x) => STOREYS.ledge * smoothstep(-0.05, 0.5, noise2(x / STOREYS.long + 31, side * 17 + 30))),
  }
}
export type Wall = ReturnType<typeof wallAlong>
const [LEFT, RIGHT] = [wallAlong(-1), wallAlong(1)]
/** The left wall for -1, the right one for 1. */
export const wallOn = (side: number): Wall => (side < 0 ? LEFT : RIGHT)
/** Which wall is the nearer one. */
export const sideOf = (x: number, z: number): number => (z < middle(x) ? -1 : 1)

/** z of a place so far into the rock on one side. */
export const zInRock = (x: number, side: number, into: number): number => {
  const { line, bulge } = wallOn(side)
  return line(x) + side * (into - bulge(x))
}
/** How far a place lies in the rock of the nearer wall, metres. Below zero on the floor between the walls. Means nothing far outside of the canyon. */
export const intoRock = (x: number, z: number): number => {
  const side = sideOf(x, z)
  const { line, bulge } = wallOn(side)
  return side * (z - line(x)) + bulge(x)
}

/** From the foot of a wall to its edge, metres. */
export const wallRun = (x: number, side: number): number => STOREYS.lower + wallOn(side).ledge(x) + STOREYS.upper
const rounded = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) ** STOREYS.round)
const unrounded = (share: number): number => 1 - (1 - clamp01(share)) ** (1 / STOREYS.round)
/** Share of its height that a wall has so far into the rock. */
export const wallShare = (x: number, side: number, into: number): number => {
  if (into <= 0) return 0
  const { at, ledge } = wallOn(side)
  const share = at(x)
  if (into <= STOREYS.lower) return share * rounded(into / STOREYS.lower)
  return share + (1 - share) * rounded((into - STOREYS.lower - ledge(x)) / STOREYS.upper)
}
/** Parts of a wall from the foot up: how far into the rock each begins and ends. */
export const storeysAt = (x: number, side: number): readonly (readonly [from: number, to: number])[] => {
  const ledge = wallOn(side).ledge(x)
  return [[0, STOREYS.lower], [STOREYS.lower, STOREYS.lower + ledge], [STOREYS.lower + ledge, STOREYS.lower + ledge + STOREYS.upper]]
}
/** The other way round: how far into the rock a wall has this share of its height, metres. In the storey that is asked for, or at its end. */
export const wallDepth = (x: number, side: number, share: number, isUpper: boolean): number => {
  const { at, ledge } = wallOn(side)
  const between = at(x)
  return isUpper
    ? STOREYS.lower + ledge(x) + STOREYS.upper * unrounded((share - between) / (1 - between))
    : STOREYS.lower * unrounded(share / between)
}

/** The top of the ridge above the valley, as if nothing had cut through it, metres. Below zero where there is none. */
const ridgeAt = (x: number, z: number): number => {
  const away = Math.abs(z - middle(x))
  const inward = inwardAt(x) + RIDGE.ragged * noise2(z / 7, x < (CANYON.from + CANYON.to) / 2 ? 5 : 15)
  const share = lerp(smoothstep(0, ENDS.beside, inward), smoothstep(-ENDS.outside, ENDS.inside, inward), smoothstep(ENDS.from, ENDS.full, away))
  if (share === 0) return -SOFT
  const bumps = fbm2(x * 0.13 + 7, z * 0.13, 2) * 1.1 + fbm2(x * 0.8, z * 0.8, 2) * 0.14
  const high = wallOn(sideOf(x, z)).high(x) + bumps - RIDGE.falls * Math.max(0, away - RIDGE.from)
  return share * (high + SOFT) - SOFT
}

/** The ground with the ridge on it, and with the canyon in the ridge. `ground` is what it was without them. The walls stand `back` by so many metres. */
export const withCanyon = (x: number, z: number, ground: number, back = 0): number => {
  if (!isNearCanyon(x)) return ground
  const share = wallShare(x, sideOf(x, z), intoRock(x, z) - back)
  if (share === 0) return ground
  return lerp(ground, softMax(ground, valleyHeight(x) + ridgeAt(x, z), SOFT), share)
}

/** How high the wall is on one side, metres. */
export const wallHeight = (x: number, side: number): number => (isNearCanyon(x) ? Math.max(0, ridgeAt(x, zInRock(x, side, wallRun(x, side)))) : 0)

/** Whether there is a wall, and not only a slope. */
export const hasWall = (x: number, side: number): boolean => wallHeight(x, side) > LOW

/** A place on a wall where somebody can stand and fall down: how far into the rock it begins, and how deep one falls there, metres. */
export interface Rim { readonly from: number; readonly drop: number }
/** The edge of a wall, and the ledge halfway up. */
export const rimAt = (x: number, side: number, isLedge: boolean): Rim => {
  const [high, { at, ledge }] = [wallHeight(x, side), wallOn(side)]
  if (isLedge) return { from: STOREYS.lower, drop: high * at(x) }
  return { from: wallRun(x, side), drop: ledge(x) > STANDS ? high * (1 - at(x)) : high }
}

/** Whether something of this size would hang on a wall, or stand right at its foot or its edge. */
export const isOnCliff = (x: number, z: number, size: number): boolean => {
  if (!isNearCanyon(x) || Math.abs(z) > WORLD.halfZ) return false
  const [into, side] = [intoRock(x, z), sideOf(x, z)]
  return into > -size && into < wallRun(x, side) + size && hasWall(x, side)
}

/** How much a place has walls beside it, 0..1: they throw back every sound. */
export const betweenWalls = (x: number, z: number): number => {
  if (!isNearCanyon(x)) return 0
  const inside = smoothstep(ECHO.low, ECHO.high, Math.min(wallHeight(x, -1), wallHeight(x, 1)))
  return inside === 0 ? 0 : inside * (1 - smoothstep(0, ECHO.fades, intoRock(x, z)))
}

/** Whether a place lies on the floor between the walls. */
export const isBetweenWalls = (x: number, z: number): boolean => isNearCanyon(x) && intoRock(x, z) < 0 && hasWall(x, sideOf(x, z))
