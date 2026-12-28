import { clamp, smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import { WORLD } from '../stream'
import { MOUNTAIN } from './mountain'

/**
 * How far from the axis of the world the player gets, metres: the thickets begin along a winding line. At the mountain
 * they leave room for all of it.
 */
const EDGE = { usual: 40, winding: 2.5, long: 34 } as const
/** At the mountain the edge lies this far behind its middle, and comes back over this stretch of the stream, metres to both sides. */
const BEHIND = 40
const BULGE = { wide: 34, narrow: 58 } as const

/** To the left (side -1) or to the right (side 1), metres from the axis of the world and not from the winding stream. */
export const rangeAt = (x: number, side: number): number => {
  const usual = EDGE.usual + EDGE.winding * noise2(x / EDGE.long, side * 11)
  if (side < 0) return usual
  const share = 1 - smoothstep(BULGE.wide, BULGE.narrow, Math.abs(x - MOUNTAIN.x))
  return usual + (MOUNTAIN.z + BEHIND - usual) * share
}

export interface RangePoint { readonly x: number; readonly z: number; readonly limited: boolean }

/** Nearest allowed spot for the player. */
export const limitToRange = (x: number, z: number): RangePoint => {
  const cx = clamp(x, WORLD.playMinX, WORLD.playMaxX)
  const cz = clamp(z, -rangeAt(cx, -1), rangeAt(cx, 1))
  return { x: cx, z: cz, limited: cx !== x || cz !== z }
}
