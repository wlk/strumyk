import { vec3, type Vec3 } from '../../core/math'
import type { Airspace } from './airspace'
import { Track, trackPoint, type Way } from './track'

/** Ways that lie so far beside the planned one are looked at, on both sides, and from one to the next, metres. */
const LANES = { count: 10, apart: 0.5 } as const
/** From one place to the next nobody changes over more lanes than these. */
const CHANGES = 3
/** Room beside the tips of their wings: how much they like to have, how much they need, and what the curve through the places must leave, metres. */
const ROOM = { likes: 1, needs: 0.35, left: 0.1 } as const
/** The curve is looked at every so many metres. */
const LOOKS = 2
/** What a way costs: a trunk that is too close, one that is closer than they like, changing the lane, and being beside the plan. */
const COSTS = { blocked: 400, tight: 14, turn: 1.6, beside: 0.05 } as const

const SPAN = 2 * LANES.count + 1

/** The calmest way between the trunks near a planned one, by its lane at every place: every way there is gets compared. */
const lanesOf = (rooms: readonly Float64Array[]): readonly number[] => {
  const cost = (n: number, lane: number): number => {
    const room = rooms[n]![lane]!
    const tight = room < ROOM.needs ? COSTS.blocked * (1 + ROOM.needs - room) : room < ROOM.likes ? COSTS.tight * (ROOM.likes - room) ** 2 : 0
    return tight + COSTS.beside * (lane - LANES.count) ** 2
  }
  let sums = Float64Array.from({ length: SPAN }, (_, lane) => cost(0, lane))
  const from = rooms.map(() => new Int8Array(SPAN))
  for (let n = 1; n < rooms.length; n++) {
    const next = new Float64Array(SPAN)
    for (let lane = 0; lane < SPAN; lane++) {
      let [best, before] = [Infinity, lane]
      for (let other = Math.max(0, lane - CHANGES); other <= Math.min(SPAN - 1, lane + CHANGES); other++) {
        const sum = sums[other]! + COSTS.turn * (other - lane) ** 2
        if (sum < best) [best, before] = [sum, other]
      }
      next[lane] = best + cost(n, lane)
      from[n]![lane] = before
    }
    sums = next
  }
  let lane = sums.indexOf(Math.min(...sums))
  const lanes = [lane]
  for (let n = rooms.length - 1; n > 0; n--) lanes.push(lane = from[n]![lane]!)
  return lanes.reverse()
}

/** The room between the tips of the wings and the next trunk in every lane beside one place. */
const roomsAt = (air: Airspace, { x, y, z }: Vec3, ax: number, az: number, wing: number): Float64Array => {
  const trunks = air.trunksNear(x, y, z, LANES.count * LANES.apart + ROOM.likes + wing)
  const roomIn = (lane: number): number => {
    const aside = (lane - LANES.count) * LANES.apart
    return Math.min(ROOM.likes, ...trunks.map((trunk) => Math.hypot(trunk.x - x - ax * aside, trunk.z - z - az * aside) - trunk.r - wing))
  }
  return Float64Array.from({ length: SPAN }, (_: unknown, lane: number) => roomIn(lane))
}

/** Who looks on, and from how far away they can tell whether a bird passes in front of a trunk or through it, metres. */
export interface Onlooker { readonly x: number; readonly z: number; readonly until: number }

/**
 * A way between the trunks beside a planned one, whose places are a few metres apart. `side` is the direction across it, from +x
 * to +z, and `wing` how far a bird reaches to its sides. Null if a trunk stands in every way where somebody would notice.
 */
export const threadThrough = (air: Airspace, places: readonly Vec3[], side: number, wing: number, onlooker: Onlooker): Way | null => {
  const [ax, az] = [Math.cos(side), Math.sin(side)]
  const lanes = lanesOf(places.map((place) => roomsAt(air, place, ax, az, wing)))
  const track = new Track(places.map(({ x, y, z }, n) => {
    const aside = (lanes[n]! - LANES.count) * LANES.apart
    return vec3(x + ax * aside, y, z + az * aside)
  }))
  const at = trackPoint()
  let beside: number = ROOM.likes
  for (let metres = 0; metres < track.length; metres += LOOKS) {
    const { x, y, z } = track.at(metres, at)
    if (Math.hypot(x - onlooker.x, z - onlooker.z) >= onlooker.until) continue
    beside = Math.min(beside, air.trunkBeside(x, y, z, wing + ROOM.likes) - wing)
    if (beside < ROOM.left) return null
  }
  return { track, beside }
}
