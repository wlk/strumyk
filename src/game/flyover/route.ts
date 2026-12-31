import { lerp, smoothstep } from '../../core/math'
import { nearestIn } from '../../core/tables'
import type { Layout } from '../../world/layout'
import { zAt } from '../../world/stream'
import type { TourStop } from '../../world/tour'
import { floors, heights, topsOf } from './floor'
import { gliding } from './glide'
import { betweenTrunks, corridor, trunksOf } from './trunks'

/** Metres between two places of the way. */
export const GRAIN = 0.5
/** The way ends this many metres before its last stop: that one is looked at, not flown over. */
const SHORT = 6
/**
 * What goes to one side and back again within fewer metres than these is smoothed away. The stream winds every dozen metres: a
 * camera that followed it would be thrown about, so the way only meets the stream near its stops.
 */
const CALM = { plan: 60, across: 55, up: 60 } as const
/** Whatever lies below is passed at least so high above it, metres. */
const LEAST = 1.5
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
  const levelled = (floor: Float64Array): Float64Array =>
    gliding(heights(floor, lift, GRAIN), CALM.up / GRAIN, { low: floor.map((y) => y + LEAST), high: floor.map(() => Infinity) })
  const planned = gliding(xs.map((x) => between(stops, x, (stop) => zAt(stop.x, stop.pass))), CALM.plan / GRAIN)
  const [tops, trunks] = [topsOf(layout), trunksOf(layout, (x) => nearestIn(planned, Math.round((first.x - x) / GRAIN)))]
  let y = levelled(floors(xs, planned, tops))
  const passing = betweenTrunks(xs, y, planned, trunks, GRAIN)
  let z = passing
  for (let round = 0; round < ROUNDS; round++) {
    z = gliding(passing, CALM.across / GRAIN, corridor(xs, y, passing, trunks))
    y = levelled(floors(xs, z, tops))
  }
  return { from: first.x, count, z, y }
}
