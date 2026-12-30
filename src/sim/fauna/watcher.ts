import type { Vec3 } from '../../core/math'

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

export const distanceTo = ({ x, z }: Pick<Watcher, 'x' | 'z'>, at: Pick<Vec3, 'x' | 'z'>): number => Math.hypot(at.x - x, at.z - z)

export const canSee = (watcher: Omit<Watcher, 'speedX' | 'speedZ'>, at: Pick<Vec3, 'x' | 'z'>): boolean => {
  const distance = distanceTo(watcher, at)
  if (distance > watcher.range) return false
  return (at.x - watcher.x) * -Math.sin(watcher.yaw) + (at.z - watcher.z) * -Math.cos(watcher.yaw) > distance * HALF_ANGLE_COS
}

/** Where a player who goes on like this will be. */
export const ahead = ({ x, z, speedX, speedZ }: Watcher, seconds: number): { readonly x: number; readonly z: number } => ({ x: x + speedX * seconds, z: z + speedZ * seconds })
