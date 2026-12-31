import { wornAtFeeder } from '../feeder/trail'
import { wornOnLand } from '../land/trail'
import { naturalHeight } from '../naturalGround'
import { placeIn } from '../site'
import { wornOnTrails } from '../trails'
import { FRAMES, trace } from './places'
import { bareness, benched, trodden, type Tread } from './tread'
import { createWay, type WayPoint } from './way'

const TREAD: Tread = { half: 0.42, level: 0.5, slope: 2.1, ends: 0.04 }
/** Points on both sides whose heights are averaged. */
const SMOOTHED = 5

/** Location 11: up from the stream, along the slope above the undercut bank, and down again. */
const LINE = trace([[-131.5, 2.6], [-128, 4.3], [-124, 6.5], [-120, 7.7], [-116, 8], [-112, 7.9], [-108, 7.7], [-104, 7.6], [-100, 8], [-96, 8.6], [-92, 9], [-88, 9], [-84, 8.7], [-80, 7.9], [-77, 6.6], [-74, 4.6], [-71.5, 2.6]], 5)

export const PATH: readonly WayPoint[] = trodden(LINE, naturalHeight, SMOOTHED)

/** People also walk along the ridge of location 7, but the ground there is level enough. */
const RIDGE: readonly WayPoint[] = ([[-10.5, -6.3], [-5, -5.9], [0, -6.2], [5, -5.8], [10, -6.1]] as const).map(([a, b]) => {
  const [x, z] = placeIn(FRAMES.bowl, a, b)
  return { x, z, y: 0 }
})

const [toPath, toRidge] = [createWay(PATH, TREAD.slope), createWay(RIDGE, TREAD.slope)]

/** The ground with the path in it. */
export const withPath = (x: number, z: number, ground: number): number => benched(TREAD, toPath(x, z), ground)

/** 1 where feet have worn the ground bare, 0 beside the paths along the stream. */
export const wornInValley = (x: number, z: number): number =>
  bareness(TREAD, Math.min(toPath(x, z)?.distance ?? Infinity, toRidge(x, z)?.distance ?? Infinity))
/** The same with the path that leads up the mountain, and the trails to the feeder, the footbridge and the jetty. */
export const wornAt = (x: number, z: number): number => Math.max(wornInValley(x, z), wornOnLand(x, z), wornAtFeeder(x, z), wornOnTrails(x, z))
