import { levelDistance, type Vec3 } from '../../core/math'

/** Where a camera is when it passes a place of the stream, across the world and up, and where it looks then. `heads`: 1 downstream, -1 up. */
export type Passing = (x: number, heads: 1 | -1) => Pick<Vec3, 'y' | 'z'> & { readonly yaw: number }

/** The player, as far as animals care. */
export interface Watcher {
  readonly x: number
  readonly z: number
  readonly yaw: number
  /** Metres per second. */
  readonly speedX: number
  readonly speedZ: number
  /** How far one can see through the haze, metres. */
  readonly range: number
  /** 0..1: how much the forest has forgotten that they are there, because they sit still. See `trust.ts`. */
  readonly stillness?: number
  /** Nobody stands there: a camera flies over the forest, and frightens nobody. */
  readonly isCamera?: boolean
  /** The whole way of that camera, if somebody knows it. It does not follow every bend of the stream, and leaves it for what lies beside it. */
  readonly passes?: Passing
  /** Height of the eyes, metres, if they are not those of somebody who stands on the ground there. */
  readonly eye?: number
}
/** Where the player stands and looks. */
export type Standpoint = Omit<Watcher, 'speedX' | 'speedZ'>

/** Wider than any screen, so that nobody appears at its edge. */
const HALF_ANGLE_COS = Math.cos((62 * Math.PI) / 180)
/** This share of the light is lost in the haze where animals count as out of sight. */
const HAZE = 1.9
const FURTHEST = 78

/** See the fog in render/shaderKit.ts: 1.9 leaves 7 % of the contrast. */
export const sightThrough = (fogDensity: number): number => Math.min(FURTHEST, HAZE / Math.max(1e-4, fogDensity))

/** Whether somebody is near enough and not too far aside. `least`: cosine of the greatest angle from the middle of the view. */
export const canSee = (watcher: Omit<Watcher, 'speedX' | 'speedZ'>, at: Pick<Vec3, 'x' | 'z'>, least = HALF_ANGLE_COS): boolean => {
  const distance = levelDistance(watcher, at)
  if (distance > watcher.range) return false
  return (at.x - watcher.x) * -Math.sin(watcher.yaw) + (at.z - watcher.z) * -Math.cos(watcher.yaw) > distance * least
}

/** Where a player who goes on like this will be. */
export const ahead = ({ x, z, speedX, speedZ }: Watcher, seconds: number): { readonly x: number; readonly z: number } => ({ x: x + speedX * seconds, z: z + speedZ * seconds })
