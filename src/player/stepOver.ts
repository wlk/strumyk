import { add, clamp01, lerp, lerp3, smoothstep, vec3, type Vec3 } from '../core/math'
import { HEEL, TIP, type Foothold, type Footing } from './foothold'
import { aheadOf } from './head'

/** The way of a boot from one foothold to the next one, over whatever is in between. */
export interface Way {
  readonly from: Foothold
  readonly to: Foothold
  /** Room below a boot that is in the air already where the way begins, metres. */
  readonly above: number
  /** How high above the straight line between the two the boot is, metres, at evenly spaced places. It goes up before a thing and comes down behind it. */
  readonly rises: readonly number[]
  /** Where the way led when the ground was looked at. */
  readonly seen: Vec3
}

/** Distance between two places at which the ground is looked at, and room below a boot that steps over something, metres. */
const SPACING = 0.06
const ROOM = 0.01
/** The ground is looked at again when the goal has moved this far, or up or down by this, metres. */
const AGAIN = { away: 0.1, up: 0.02 } as const
/** Up and down beside what is stepped over: metres per metre. */
const STEEP = 1.5
/** Right in front of a thing the foot first goes straight up, right behind it straight down: shares of the time for every metre, and at most. */
const STRAIGHT = { perMetre: 1.5, most: 0.25 } as const

/** `yaw`: direction of the boot, which is not that of the way for somebody who walks backwards or to the side. */
export const wayBetween = (footing: Footing, from: Foothold & { readonly lifted?: number }, to: Foothold, yaw: number): Way => {
  const above = from.lifted ?? 0
  const [dx, dz] = [to.at.x - from.at.x, to.at.z - from.at.z]
  const long = Math.hypot(dx, dz)
  if (long < SPACING) return { from, to, above, rises: [], seen: to.at }
  const ahead = aheadOf(yaw)
  const along = (ahead.x * dx + ahead.z * dz) / long
  const places = Math.ceil(long / SPACING)
  const step = long / places
  // The boot covers this part of the way, seen from the ankle and counted in places.
  const [behind, before] = [Math.min(HEEL * along, TIP * along) / step, Math.max(HEEL * along, TIP * along) / step]
  // What is behind the boot where it stands now does not matter any more, nor what is ahead of it where it is going.
  const [first, last] = [Math.ceil(behind), places + Math.floor(before)]
  const heights = Array.from({ length: last - first + 1 }, (_, i) => {
    const share = (i + first) / places
    return footing(from.at.x + dx * share, from.at.z + dz * share) ?? -Infinity
  })
  const rises = Array.from({ length: places + 1 }, (_, i) => {
    const [level, pitch] = [lerp(from.at.y, to.at.y, i / places), Math.tan(lerp(from.slope, to.slope, i / places)) * along * step]
    let rise = 0
    // One place more on each side: an edge can be anywhere between two of them.
    for (let k = Math.max(first, i - 1 + Math.floor(behind)); k <= Math.min(last, i + 1 + Math.ceil(before)); k++) {
      rise = Math.max(rise, heights[k - first]! - level - (k - i) * pitch)
    }
    return rise > ROOM ? rise + ROOM : 0
  })
  return { from, to, above, rises: spread(rises, STEEP * step), seen: to.at }
}
/** The same step to another place, a little further every time. The ground in between is not looked at again for every bit of that. */
export const redirected = (footing: Footing, way: Way, to: Foothold, yaw: number): Way =>
  (Math.hypot(to.at.x - way.seen.x, to.at.z - way.seen.z) > AGAIN.away || Math.abs(to.at.y - way.seen.y) > AGAIN.up ? wayBetween(footing, way.from, to, yaw) : { ...way, to })

/** Before and behind every place it is no lower than by `slower` for each place in between. */
const spread = (rises: readonly number[], slower: number): readonly number[] => {
  const spreading = (all: readonly number[]): readonly number[] => {
    let most = 0
    return all.map((rise) => (most = Math.max(rise, most - slower)))
  }
  return spreading(spreading(rises).toReversed()).toReversed()
}

/** How high above the straight line a boot is at this share of the way. */
const clearedAt = ({ rises }: Way, share: number): number => {
  const place = share * (rises.length - 1)
  const before = Math.floor(place)
  return lerp(rises[before] ?? 0, rises[before + 1] ?? rises[before] ?? 0, place - before)
}

/** How much of the way is behind a foot that is here. */
const passed = ({ from, to }: Way, at: Vec3): number => {
  const [dx, dz] = [to.at.x - from.at.x, to.at.z - from.at.z]
  const square = dx * dx + dz * dz
  return square > 0 ? clamp01(((at.x - from.at.x) * dx + (at.z - from.at.z) * dz) / square) : 0
}

/**
 * Where a boot is after this share of the time, with so much room below it on flat ground. `arrival`: how fast it still is at the
 * end, 1 is the average, and `departure` the same for the beginning. A foot that is here `now` does not go back, although the way
 * over the edge of a step takes another time.
 */
export const swungAt = (way: Way, time: number, room: number, arrival: number, now = way.from.at, departure = 0): Foothold & { readonly lifted: number } => {
  const { from, to, above } = way
  const [first, last] = [clearedAt(way, 0), clearedAt(way, 1)]
  const [up, down] = [Math.min(STRAIGHT.most, first * STRAIGHT.perMetre), Math.min(STRAIGHT.most, last * STRAIGHT.perMetre)]
  const t = clamp01((time - up) / (1 - up - down))
  const share = Math.max(passed(way, now), t * (departure + t * (3 - 2 * departure - arrival + (departure + arrival - 2) * t)))
  const straight = (up > 0 ? smoothstep(0, up, time) : 1) * (down > 0 ? 1 - smoothstep(1 - down, 1, time) : 1)
  // What is in the air already does not go up as much again.
  const left = above * (1 - share)
  const lifted = clearedAt(way, share) * straight + Math.hypot(room, left)
  return { at: add(lerp3(from.at, to.at, share), vec3(0, lifted - left, 0)), slope: lerp(from.slope, to.slope, share), lifted }
}
