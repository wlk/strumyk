import { smoothLine } from '../../core/curve'
import { bareness, benched, trodden, type Tread } from '../spots/tread'
import { createWay, type WayPoint } from '../spots/way'
import type { Spot } from '../site'
import { HOLLOW_WAY } from './forms'
import { untroddenHeight } from './land'

const TREAD: Tread = { half: 0.45, level: 0.6, slope: 2.4, ends: 0.03 }
/** Points on both sides whose heights are averaged. */
const SMOOTHED = 6
const POINTS_PER_CORNER = 8

/**
 * The way up the mountain: from the trunk that lies across the stream along the slope to the shoulder, and from there back to
 * the top. Straight up it would be twice as steep.
 */
const CORNERS: readonly Spot[] = [
  [31.8, 7.8], [30, 13.4], [21.5, 18.8], [13.5, 23.5], [8.5, 30], [5.5, 37.5], [3.8, 45.5], [6.5, 53.5], [12.5, 57.5], [18.5, 55.5], [22.5, 51.8], [27, 53.2], [32, 57.6],
]
export const MOUNTAIN_PATH: readonly WayPoint[] = trodden(smoothLine(CORNERS, POINTS_PER_CORNER), untroddenHeight, SMOOTHED)
const toPath = createWay(MOUNTAIN_PATH, TREAD.slope)
const toHollowWay = createWay(HOLLOW_WAY.map(([x, z]) => ({ x, z, y: 0 })), TREAD.slope)

/** How far a place is from the middle of a path on the land, metres. Infinity where none is close. */
export const fromPath = (x: number, z: number): number => Math.min(toPath(x, z)?.distance ?? Infinity, toHollowWay(x, z)?.distance ?? Infinity)
/** 1 where feet have worn the ground bare, 0 beside the path. */
export const wornOnLand = (x: number, z: number): number => bareness(TREAD, fromPath(x, z))

/** The land away from the stream, with the path in it. */
export const landHeight = (x: number, z: number): number => benched(TREAD, toPath(x, z), untroddenHeight(x, z))
