import { lerp, smoothstep } from '../../core/math'
import { wornOnLand } from '../land/trail'
import { naturalHeight } from '../naturalGround'
import { placeIn, type Spot } from '../site'
import { FRAMES, trace } from './places'
import { createWay, type WayPoint } from './way'

/** Half width of the trodden strip, and from where to where its level ground turns into the slope, metres. */
const TREAD = { half: 0.42, level: 0.5, slope: 2.1 } as const
/** At both ends the path comes out of the untouched ground, over this share of its length. */
const ENDS = 0.04
/** Points on both sides whose heights are averaged: feet wear down what sticks out. */
const SMOOTHED = 5

/** Location 11: up from the stream, along the slope above the undercut bank, and down again. */
const LINE = trace([[-131.5, 2.6], [-128, 4.3], [-124, 6.5], [-120, 7.7], [-116, 8], [-112, 7.9], [-108, 7.7], [-104, 7.6], [-100, 8], [-96, 8.6], [-92, 9], [-88, 9], [-84, 8.7], [-80, 7.9], [-77, 6.6], [-74, 4.6], [-71.5, 2.6]], 5)

const withHeights = (line: readonly Spot[]): readonly WayPoint[] => {
  const ground = line.map(([x, z]) => naturalHeight(x, z))
  return line.map(([x, z], n) => {
    const around = ground.slice(Math.max(0, n - SMOOTHED), n + SMOOTHED + 1)
    return { x, z, y: around.reduce((sum, y) => sum + y, 0) / around.length }
  })
}

export const PATH: readonly WayPoint[] = withHeights(LINE)

/** People also walk along the ridge of location 7, but the ground there is level enough. */
const RIDGE: readonly WayPoint[] = ([[-10.5, -6.3], [-5, -5.9], [0, -6.2], [5, -5.8], [10, -6.1]] as const).map(([a, b]) => {
  const [x, z] = placeIn(FRAMES.bowl, a, b)
  return { x, z, y: 0 }
})

const [toPath, toRidge] = [createWay(PATH, TREAD.slope), createWay(RIDGE, TREAD.slope)]

/** The path is cut into the slope on one side and filled up on the other. */
export const benched = (x: number, z: number, ground: number): number => {
  const nearest = toPath(x, z)
  if (!nearest) return ground
  const { distance, y, along } = nearest
  const share = (1 - smoothstep(TREAD.level, TREAD.slope, distance)) * smoothstep(0, ENDS, along) * (1 - smoothstep(1 - ENDS, 1, along))
  return lerp(ground, y, share)
}

/** 1 where feet have worn the ground bare, 0 beside the paths along the stream. */
export const wornInValley = (x: number, z: number): number =>
  1 - smoothstep(TREAD.half * 0.5, TREAD.half * 1.7, Math.min(toPath(x, z)?.distance ?? Infinity, toRidge(x, z)?.distance ?? Infinity))
/** The same with the path that leads up the mountain. */
export const wornAt = (x: number, z: number): number => Math.max(wornInValley(x, z), wornOnLand(x, z))
