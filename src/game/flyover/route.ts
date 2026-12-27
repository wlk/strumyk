import { lerp, smoothstep } from '../../core/math'
import type { Layout } from '../../world/layout'
import { zAt } from '../../world/stream'
import type { TourStop } from '../../world/tour'
import { floors, heights, topsOf } from './floor'
import { evened } from './rows'
import { aside, betweenTrunks, trunksOf } from './trunks'

/** Metres between two places of the way. */
export const GRAIN = 0.5
/** The way ends this many metres before its last stop: that one is looked at, not flown over. */
const SHORT = 6
/**
 * The stream winds a few metres to each side every dozen metres. A camera that followed it would be thrown about, so
 * the way only meets the stream at its stops, and is rounded over so many metres between them.
 */
const ROUNDED = 6
/** Moving aside changes what lies below, and the new height may meet another trunk: so often it is looked at again. */
const ROUNDS = 2

/** The way of the camera: places every `GRAIN` metres, which lead upstream from `from`. */
export interface Route {
  readonly from: number
  readonly count: number
  /** Across the world and up, for each place. */
  readonly z: Float64Array
  readonly y: Float64Array
}

/** A value at x that goes from stop to stop without a kink. Stops lead upstream. */
const between = (stops: readonly TourStop[], x: number, valueOf: (stop: TourStop) => number): number => {
  const next = stops.findIndex((stop) => stop.x <= x)
  if (next === 0) return valueOf(stops[0]!)
  if (next < 0) return valueOf(stops.at(-1)!)
  const [a, b] = [stops[next - 1]!, stops[next]!]
  return lerp(valueOf(a), valueOf(b), smoothstep(a.x, b.x, x))
}

/** Where the camera flies: from stop to stop, above all that lies there and between all that stands there. */
export const planRoute = (layout: Layout, stops: readonly TourStop[]): Route => {
  const [first, last] = [stops[0], stops.at(-1)]
  if (!first || !last || first.x - last.x <= SHORT) throw new Error('A flight needs a way: stops that lead upstream')
  const count = Math.floor((first.x - last.x - SHORT) / GRAIN) + 1
  const xs = Float64Array.from({ length: count }, (_, n) => first.x - n * GRAIN)
  const lift = xs.map((x) => between(stops, x, ({ lift: up }) => up))
  const [tops, trunks] = [topsOf(layout), trunksOf(layout)]
  const rounding = Math.round(ROUNDED / GRAIN)
  const planned = evened(evened(xs.map((x) => between(stops, x, (stop) => zAt(stop.x, stop.pass))), rounding), rounding)
  const above = floors(xs, planned, tops)
  let z = betweenTrunks(xs, heights(above, lift, GRAIN), planned, trunks, GRAIN)
  let floor = floors(xs, z, tops, { z: planned, floor: above })
  let y = heights(floor, lift, GRAIN)
  for (let round = 0; round < ROUNDS; round++) {
    const moved = aside(xs, y, z, trunks, GRAIN)
    floor = floors(xs, moved, tops, { z, floor })
    z = moved
    y = heights(floor, lift, GRAIN)
  }
  return { from: first.x, count, z, y }
}
