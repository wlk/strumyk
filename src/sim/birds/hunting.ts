import { HABITS, type SkyBird } from '../../config/skyBirds'
import { length, lerp, lerp3, sub, vec3, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { Airspace } from './airspace'
import { Track, trackPoint, type Way } from './track'

/** Open water, or grass, with insects or fish: metres along the stream, and to both sides of its middle. */
export interface HuntingGround {
  readonly from: number
  readonly to: number
  readonly reach: number
  /** What stands or grows there reaches so high, metres. */
  readonly low: number
  /** How many hunt there on a fine day in spring. */
  readonly birds: Readonly<Partial<Record<SkyBird, number>>>
}
/** The lake, the pond, the beaver pond and the meadow. */
export const HUNTING_GROUNDS: readonly HuntingGround[] = [
  { from: 608, to: 655, reach: 6.8, low: 0.4, birds: { swallow: 7, gull: 4 } },
  { from: 119, to: 145, reach: 5, low: 0.4, birds: { swallow: 4 } },
  { from: -227, to: -176, reach: 5, low: 0.4, birds: { swallow: 4 } },
  { from: 196, to: 240, reach: 8, low: 1.3, birds: { swallow: 3 } },
]

/** How high they fly above that, metres, the room that they keep to trunks, and the radius of their turns. */
interface Hunt { readonly up: readonly [number, number]; readonly room: number; readonly radius: readonly [number, number] }
const HUNTS: Readonly<Partial<Record<SkyBird, Hunt>>> = {
  swallow: { up: [0, 5.6], room: 0.6, radius: [3, 5] }, gull: { up: [3.2, 9.5], room: 1.6, radius: [4.8, 6.4] },
}
/** There and back again so many times in one round. */
const LAPS = [2, 3] as const
/** A half turn is planned with so many corners, and the way to the next one with so many more. */
const ARC = 7
const BETWEEN = 2
const PLACES = ARC + BETWEEN
/** The way is looked at every so many metres. */
const LOOKS = 1.2
/** Above banks and islands they stay this much higher than the highest place so many metres around, metres. */
const BANK = { above: 0.45, around: 1.8 } as const
/**
 * So many half turns are tried, one after the other, until the way through one touches nothing. Whole rounds at random nearly always
 * touched something: of a hundred for a gull over the lake one was free. The way cuts corners, so there is more room beside them, metres.
 */
const TRIES = 16
const CUTS = 0.12

interface HalfTurn { readonly x: number; readonly z: number; readonly radius: number; /** The end of the water where it turns. */ readonly end: 1 | -1; readonly side: 1 | -1 }
interface Spot { readonly x: number; readonly z: number }

/** The corners of a half turn at one end of the water, tangents and all. */
const arcOf = ({ x, z, radius, end, side }: HalfTurn): readonly Spot[] => Array.from({ length: ARC }, (_, n) => {
  const angle = (n / (ARC - 1) - 0.5) * Math.PI
  return { x: x + end * radius * Math.cos(angle), z: z + side * radius * Math.sin(angle) }
})
/** The corners on the way from the end of one to the beginning of the next. */
const linkOf = (a: Spot, b: Spot): readonly Spot[] => Array.from({ length: BETWEEN }, (_, k) => ({ x: lerp(a.x, b.x, (k + 1) / (BETWEEN + 1)), z: lerp(a.z, b.z, (k + 1) / (BETWEEN + 1)) }))

const highestAround = (air: Airspace, x: number, z: number): number =>
  Math.max(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => air.levelAt(x + a! * BANK.around, z + b! * BANK.around)))

/** Whether nothing is in the way along these corners. */
const isWayClear = (air: Airspace, corners: readonly Vec3[], room: number): boolean => corners.every((b, n) => {
  const a = corners[Math.max(0, n - 1)]!
  const looks = Math.max(1, Math.ceil(length(sub(b, a)) / LOOKS))
  return Array.from({ length: looks }, (_, k) => lerp3(a, b, (k + 1) / looks)).every(({ x, y, z }) => air.isOpen(x, y, z, room))
})
const isClear = (air: Airspace, track: Track, room: number): boolean => {
  const at = trackPoint()
  for (let metres = 0; metres < track.length; metres += LOOKS) {
    track.at(metres, at)
    if (!air.isOpen(at.x, at.y, at.z, room)) return false
  }
  return true
}

/**
 * One round over the water: up and down it, with a half turn at every end. Null if it would touch something. It yields after every half turn
 * that it has tried: a whole round takes some milliseconds on a phone, too long for one step.
 */
export function* huntOver(air: Airspace, random: Random, { from, to, reach, low, birds }: HuntingGround, bird: SkyBird): Generator<void, Way | null> {
  const hunt = HUNTS[bird]
  if (!hunt || !birds[bird]) return null
  const { up: [least, most], room, radius: [tight, wide] } = hunt
  const [middle, half, turns] = [lerp(from, to, 0.5), (to - from) / 2, 2 * Math.round(between(random, ...LAPS))]
  const water = air.levelAt(middle, 0)
  const waves = [Math.round(between(random, 2, 4)), random() * 2 * Math.PI] as const
  /** The corner that is the `n`th of all. */
  const lifted = ({ x, z }: Spot, n: number): Vec3 => {
    const wave = 0.5 + 0.5 * Math.sin((n / (turns * PLACES)) * waves[0] * 2 * Math.PI + waves[1])
    // Mostly low, where the insects are.
    return vec3(x, Math.max(water + low + lerp(least, most, wave * wave), highestAround(air, x, z) + BANK.above), z)
  }
  /** The way to the next half turn, and through it. After the last one it goes back to where the first one began. */
  const nextTurn = function* (n: number, corners: readonly Vec3[]): Generator<void, readonly Vec3[] | null> {
    const [last, first] = [corners.at(-1), corners[0]]
    for (let tries = 0; tries < TRIES; tries++) {
      const radius = between(random, tight, Math.min(wide, reach))
      const end = n % 2 === 0 ? 1 : -1
      const arc = arcOf({ radius, end, side: random() < 0.5 ? 1 : -1, x: middle + end * (half - radius) * between(random, 0.35, 1), z: between(random, -1, 1) * (reach - radius) })
      const way = [...(last ? linkOf(last, arc[0]!) : []), ...arc, ...(n === turns - 1 ? linkOf(arc.at(-1)!, first!) : [])].map((spot, k) => lifted(spot, corners.length + k))
      if (isWayClear(air, [...(last ? [last] : []), ...way, ...(n === turns - 1 ? [first!] : [])], room + CUTS)) return way
      yield
    }
    return null
  }
  let corners: readonly Vec3[] = []
  for (let n = 0; n < turns; n++) {
    const next = yield* nextTurn(n, corners)
    if (!next) return null
    corners = [...corners, ...next]
    yield
  }
  const track = new Track(corners, true)
  return isClear(air, track, room) ? { track, beside: room - HABITS[bird].span / 2 } : null
}
