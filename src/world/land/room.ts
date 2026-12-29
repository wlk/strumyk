import { createRandom, type Random } from '../../core/random'
import { isOnCliff } from '../canyon'
import type { BoulderPlacement, ItemSpawn } from '../layout'
import { distanceToWalls } from '../site'
import { barrenAt } from '../spots/ground'
import type { Occupies } from '../spots'
import { valleyWidth } from '../stream'
import { fromSandPit } from './forms'
import { landShare } from './land'
import { fromChute, fromTop, MOUNTAIN } from './mountain'
import { rangeAt } from './range'
import { fromPath } from './trail'

/** Room for what lies there or rolls down: around the middle of the top, beside the middle of the gully and of the path, metres, and in the sand pit, as a share of its size. */
const ROOM = { top: MOUNTAIN.top + 0.4, chute: 3.1, path: 1.1, sandPit: 1.12 } as const
/** The mountain with its foot, metres from its middle. */
const SLOPES = 56

export const isOnMountain = (x: number, z: number): boolean => fromTop(x, z) < SLOPES

/** Where nothing may stand on the land, so that one can walk, see and let things roll. */
export const isOpen = (x: number, z: number, size: number): boolean =>
  fromTop(x, z) < ROOM.top + size || fromChute(x, z) < ROOM.chute + size || fromPath(x, z) < ROOM.path + size || fromSandPit(x, z) < ROOM.sandPit

/** Whether a place belongs to the land beside the valley, where nothing was laid out along the stream. */
export const isOnLand = (x: number, z: number): boolean => landShare(x, z) > 0

/** From the edge of the valley to where the player turns back, metres from the axis of the world. */
export const walkedAt = (x: number, side: number): readonly [from: number, to: number] => [valleyWidth(x, side) + 1, rangeAt(x, side)]

/**
 * Every stretch of the land has its own numbers, on both sides of the valley: a change in one place leaves all others as they are.
 * `n`: which stretch it is.
 */
export const randomOf = (seed: number, n: number, side: number): Random => createRandom(seed + (n + 1000) * 15485863 + side)

/** What stands in the way of new things on the land, apart from trees. */
export const isBlocked = (x: number, z: number, size: number, isTaken: Occupies): boolean =>
  isOpen(x, z, size) || !isOnLand(x, z) || isTaken(x, z, size) || distanceToWalls(x, z) < size + 1 || barrenAt(x, z) > 0.2 || isOnCliff(x, z, size)

/** What lies there is looked up by stretches of this length, metres. */
const CELL = 8
/** Radius of a boulder for every unit of its scale, and room around a loose thing, metres. */
export const BOULDER_RADIUS = 0.13
const THING = 0.4

interface Circle { readonly x: number; readonly z: number; readonly r: number }
/** Whether something of a size would stand in one of these circles. */
const besideCircles = (circles: readonly Circle[]): Occupies => {
  const cells = Map.groupBy(circles, ({ x }) => Math.floor(x / CELL))
  return (x, z, size) => {
    const cell = Math.floor(x / CELL)
    return [cell - 1, cell, cell + 1].some((n) => cells.get(n)?.some((circle) => Math.hypot(circle.x - x, circle.z - z) < circle.r + size))
  }
}
export const besideBoulders = (boulders: readonly BoulderPlacement[]): Occupies => besideCircles(boulders.map(({ x, z, scale }) => ({ x, z, r: scale * BOULDER_RADIUS })))
export const besideThings = (things: readonly ItemSpawn[]): Occupies => besideCircles(things.map(({ x, z }) => ({ x, z, r: THING })))
