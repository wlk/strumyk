import { lerp, smoothstep } from '../../core/math'
import { smoothLine } from '../../core/curve'
import { createWay, type WayPoint } from '../spots/way'
import type { Spot } from '../site'
import { HOLLOW_WAY } from './forms'
import { untroddenHeight } from './land'

/** Half width of the trodden strip, and from where to where its level ground turns into the slope, metres. */
const TREAD = { half: 0.45, level: 0.6, slope: 2.4 } as const
/** At both ends the path comes out of the untouched ground, over this share of its length. */
const ENDS = 0.03
/** Points on both sides whose heights are averaged: feet wear down what sticks out. */
const SMOOTHED = 6
const POINTS_PER_CORNER = 8

/**
 * The way up the mountain: from the trunk that lies across the stream along the slope to the shoulder, and from there back to
 * the top. Straight up it would be twice as steep.
 */
const CORNERS: readonly Spot[] = [
  [31.8, 7.8], [30, 13.4], [21.5, 18.8], [13.5, 23.5], [8.5, 30], [5.5, 37.5], [3.8, 45.5], [6.5, 53.5], [12.5, 57.5], [18.5, 55.5], [22.5, 51.8], [27, 53.2], [32, 57.6],
]
export const MOUNTAIN_PATH: readonly WayPoint[] = (() => {
  const line = smoothLine(CORNERS, POINTS_PER_CORNER)
  const ground = line.map(([x, z]) => untroddenHeight(x, z))
  return line.map(([x, z], n) => {
    const around = ground.slice(Math.max(0, n - SMOOTHED), n + SMOOTHED + 1)
    return { x, z, y: around.reduce((sum, y) => sum + y, 0) / around.length }
  })
})()
const toPath = createWay(MOUNTAIN_PATH, TREAD.slope)
const toHollowWay = createWay(HOLLOW_WAY.map(([x, z]) => ({ x, z, y: 0 })), TREAD.slope)

/** How far a place is from the middle of a path on the land, metres. Infinity where none is close. */
export const fromPath = (x: number, z: number): number => Math.min(toPath(x, z)?.distance ?? Infinity, toHollowWay(x, z)?.distance ?? Infinity)
/** 1 where feet have worn the ground bare, 0 beside the path. */
export const wornOnLand = (x: number, z: number): number => 1 - smoothstep(TREAD.half * 0.5, TREAD.half * 1.7, fromPath(x, z))

/** The land away from the stream. The path is cut into the slope on one side and filled up on the other. */
export const landHeight = (x: number, z: number): number => {
  const ground = untroddenHeight(x, z)
  const nearest = toPath(x, z)
  if (!nearest) return ground
  const { distance, y, along } = nearest
  const share = (1 - smoothstep(TREAD.level, TREAD.slope, distance)) * smoothstep(0, ENDS, along) * (1 - smoothstep(1 - ENDS, 1, along))
  return lerp(ground, y, share)
}
