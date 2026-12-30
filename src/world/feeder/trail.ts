import { smoothLine } from '../../core/curve'
import { smoothstep } from '../../core/math'
import { localOf, placeIn, type Frame, type Spot } from '../site'
import { bareness, type Tread } from '../spots/tread'
import { createWay, type Way } from '../spots/way'
import { FEEDER, HIDE, TRAY } from './place'

/**
 * Few people come here: a faint trail leads from the beginning of the walk up the slope, past the open end of the hide and on to the feeder.
 * It only shows on the ground, which stays as high as it was. Whatever asks where trees may stand must not know of it, because they stood here before.
 */
const TREAD: Tread = { half: 0.42, level: 0, slope: 1, ends: 0 }
/** How bare the ground gets there, 0..1: people walk here now and then, and deer come to the tray every night. */
const WORN = { trail: 0.8, floor: 0.8, tray: 0.95 } as const
const POINTS_PER_CORNER = 6
/** Metres beyond the tray and beyond the bench: up to `bare` the ground is worn, from `grown` on it is not. */
const AROUND = { tray: { bare: 0.7, grown: 2.1 }, bench: { bare: 0.1, grown: 0.7 } } as const
/** Half of the floor of the hide, along the bench, and where it begins and ends across: metres. */
const FLOOR = { half: 1.1, from: 0.1, to: 0.9 } as const

/** The open end of the hide that people come to first, and its floor. */
const [DOOR, INSIDE]: readonly [Spot, Spot] = [placeIn(HIDE, 1.75, 0.35), placeIn(HIDE, 0.4, 0.5)]
export const WAY_UP: readonly Spot[] = [[9.6, -3.4], [8.4, -5.6], [7.2, -8.4], [6, -10.8], [5.6, -12.8], [5.9, -14.8], [4.8, -17.2], [3.2, -19.2], [1.7, -21.2], [1.2, -23.6], [0.9, -25.4], [0.2, -26.6]]
export const TO_FEEDER: readonly Spot[] = [WAY_UP.at(-1)!, [-1.2, -26.7], [-2.6, -27.1], [-4, -28.4], [-5.6, -30], [-7.6, -31.6], [-10, -33.2], [-12.2, -34.9]]
export const TO_BENCH: readonly Spot[] = [WAY_UP.at(-1)!, DOOR, INSIDE]

const wayOf = (corners: readonly Spot[]): Way => createWay(smoothLine(corners, POINTS_PER_CORNER).map(([x, z]) => ({ x, z, y: 0 })), TREAD.slope)
const WAYS = [WAY_UP, TO_FEEDER, TO_BENCH].map(wayOf)

/** Metres from a rectangle in the axes of a frame, 0 inside. */
const outside = (frame: Frame, x: number, z: number, halfA: number, from: number, to: number): number => {
  const [a, b] = localOf(frame, x, z)
  return Math.hypot(Math.max(0, Math.abs(a) - halfA), Math.max(0, from - b, b - to))
}
const wornAround = (distance: number, { bare, grown }: { readonly bare: number; readonly grown: number }): number => 1 - smoothstep(bare, grown, distance)

/** Everything worn lies within this part of the world. */
const AREA = { minX: -18, maxX: 11, minZ: -40, maxZ: -2 } as const

/** 1 where the ground is bare, 0 where nobody walks. */
export const wornAtFeeder = (x: number, z: number): number => {
  if (x < AREA.minX || x > AREA.maxX || z < AREA.minZ || z > AREA.maxZ) return 0
  const trail = Math.max(...WAYS.map((way) => bareness(TREAD, way(x, z)?.distance ?? Infinity)))
  return Math.max(
    WORN.trail * trail, WORN.tray * wornAround(outside(FEEDER, x, z, TRAY.halfA, -TRAY.halfB, TRAY.halfB), AROUND.tray),
    WORN.floor * wornAround(outside(HIDE, x, z, FLOOR.half, FLOOR.from, FLOOR.to), AROUND.bench),
  )
}
