import { add, scale, vec3, type Vec3 } from '../core/math'
import { aheadOf } from './head'
import type { Seat } from './sitting'

/**
 * Nobody sits down with the `boots` in more water than this, and nobody `wades` through more of it to get there. The seat is `above` the water,
 * everywhere `around` it, and what it belongs to lies in no more of it than `under`. Before, a log out in a pond was a seat as soon as it
 * looked out of the water. Whoever stands on it already need not get there: a deck and a trunk over the stream are dry, however deep the
 * water below them is. Metres.
 */
const DRY = { boots: 0.1, wades: 0.25, above: 0.2, around: 0.3, under: 0.12 } as const
/** Whoever sits there already stays until the water has come so far up the boots, or so close to the seat: a wave is no flood. Metres. */
const FLOOD = { boots: 0.34, above: 0.01 } as const

/** The water around a seat. */
export interface Wet {
  /** Null where there is none. */
  readonly surfaceAt: (x: number, z: number) => number | null
  readonly depthAt: (x: number, z: number) => number
  /** Ice carries somebody there, and it does not matter what is below it. */
  readonly carriesAt: (x: number, z: number) => boolean
}

const above = ({ surfaceAt }: Wet, { x, y, z }: Vec3): number => y - (surfaceAt(x, z) ?? -Infinity)
const depthBelow = ({ depthAt, carriesAt }: Wet, { x, z }: Vec3): number => (carriesAt(x, z) ? 0 : depthAt(x, z))

/** Whether it makes sense to sit down there, as far as the water goes. */
export const isDrySeat = (water: Wet, { from, before, boots, top, yaw }: Seat): boolean => {
  const [ahead, right] = [aheadOf(yaw), aheadOf(yaw - Math.PI / 2)]
  const around = [vec3(0, 0, 0), ahead, right, scale(ahead, -1), scale(right, -1)].map((way) => add(top, scale(way, DRY.around)))
  const isWithinReach = before !== null || (depthBelow(water, from) < DRY.wades && depthBelow(water, top) < DRY.under)
  return isWithinReach && above(water, boots) > -DRY.boots && around.every((at) => above(water, at) > DRY.above)
}

/** Whether somebody who sits there may stay. */
export const isAboveFlood = (water: Wet, { boots, top }: Seat): boolean => above(water, boots) > -FLOOD.boots && above(water, top) > FLOOD.above
