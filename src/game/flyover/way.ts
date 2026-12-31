import type { TourSight, Turning } from '../../world/tour'
import { GRAIN, type Route } from './route'

/** The route in one of its two directions: places every `GRAIN` metres from one end to the other. */
export interface Way {
  /** -1 leads upstream, 1 downstream. */
  readonly heads: 1 | -1
  readonly x: Float64Array
  readonly y: Float64Array
  readonly z: Float64Array
}

export const upstream = ({ from, count, y, z }: Route): Way => ({ heads: -1, x: Float64Array.from({ length: count }, (_, n) => from - n * GRAIN), y, z })

/** The same places the other way round. */
export const backAlong = ({ heads, x, y, z }: Way): Way => ({ heads: heads === 1 ? -1 : 1, x: x.toReversed(), y: y.toReversed(), z: z.toReversed() })

/** How many metres before a place of the stream somebody is who comes along a way. Below zero it lies behind them. */
export const metresBefore = ({ heads }: Pick<Way, 'heads'>, x: number, place: number): number => (place - x) * heads

/** When the camera turns to a sight on this way, if the tour says so. */
export const turningOf = ({ heads }: Pick<Way, 'heads'>, { turning }: TourSight): Turning | undefined => turning?.[heads === -1 ? 'up' : 'down']
