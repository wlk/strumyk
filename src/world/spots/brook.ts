import { clamp01, lerp, smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import { naturalHeight } from '../naturalGround'
import type { Spot } from '../site'
import { bedHeight } from '../stream'
import { trace } from './places'
import { areaAround, createWay, type WayPoint } from './way'

/** Half width at the spring and at the mouth, how deep it cut itself in, and how its banks rise: metres, and metres per metre. */
const CHANNEL = { spring: 0.17, mouth: 0.4, depth: 0.34, bank: 0.8, hollow: 0.03 } as const
/** Its bed ends this much above that of the stream. */
const STEP_DOWN = 0.03
/** Least fall from one point to the next, metres. */
const FALL = 0.012

/** Location 10: a side brook on the left bank. It comes out of the slope and meets the stream at a sharp angle. */
const LINE = trace([[-157.5, -10.6], [-155.2, -9.2], [-153.2, -7.4], [-151.6, -5.9], [-149.6, -5], [-147.8, -3.9], [-146.4, -2.4], [-145, -0.7]], 6)

/** From the mouth upward the bed never lies deeper than the bed below it. */
const withBed = (line: readonly Spot[]): readonly WayPoint[] => {
  const mouth = bedHeight(line.at(-1)![0]) + STEP_DOWN
  let y = Infinity
  return line.map(([x, z], n) => {
    y = Math.min(y - FALL, naturalHeight(x, z) - CHANNEL.depth)
    return { x, z, y: Math.max(y, mouth + (line.length - 1 - n) * FALL) }
  })
}

export const BROOK: readonly WayPoint[] = withBed(LINE)
/** Where its water comes out of the ground, how much of it there is, as a share of what the stream carries below its mouth, and where that is. */
export const SPRING = { x: LINE[1]![0], z: LINE[1]![1], radius: 0.12, share: 0.14, mouth: LINE.at(-1)![0] } as const

/** Sand reaches this far beyond the water: the bank is drawn in steps that a sharper border would show, metres. */
const SHORE = 0.34
const REACH = 2.4
/** Usual depth of its water, metres. */
export const BROOK_DEPTH = 0.015
/** All of the brook lies in this part of the world. */
export const BROOK_AREA = areaAround(LINE, REACH)
const toBrook = createWay(BROOK, REACH)

const widthAt = (along: number, x: number, z: number): number => lerp(CHANNEL.spring, CHANNEL.mouth, along) * (1 + 0.35 * noise2(x * 1.3, z * 1.3))

/** The bed and the low banks of the brook. It only takes ground away. */
export const carved = (x: number, z: number, ground: number): number => {
  const nearest = toBrook(x, z)
  if (!nearest) return ground
  const { distance, y, along } = nearest
  const width = widthAt(along, x, z)
  const beside = Math.max(0, distance - width + noise2(x * 4, z * 4) * 0.05)
  return Math.min(ground, y - CHANNEL.hollow * (1 - clamp01(distance / width) ** 2) + beside * CHANNEL.bank * (0.6 + beside))
}

/** 1 in the bed of the brook, 0 beside it. */
export const brookAt = (x: number, z: number): number => {
  const nearest = toBrook(x, z)
  if (!nearest) return 0
  const width = widthAt(nearest.along, x, z)
  return 1 - smoothstep(width, width + SHORE, nearest.distance)
}

/** Whether something here could hold back the brook when it is high. */
export const isNearBrook = (x: number, z: number): boolean => toBrook(x, z) !== null
