import { add, clamp01, dot, length, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { START, walkScene, type Moment } from './walkScene'

/** From the middle of the trunk back to where the player begins, metres. */
export const AWAY = 1.2

export interface Trunk {
  readonly top: number
  readonly radius?: number
  /** How far it is turned away from lying straight across the way, radians. */
  readonly askew?: number
  /** Not fallen: a tree. */
  readonly stands?: boolean
}
export type Climbed = Moment

/** A player on level ground of height 0 in front of a trunk. */
export const climbScene = ({ top, radius = 0.18, askew = 0, stands = false }: Trunk) => {
  const [middle, half] = [vec3(START.x + AWAY, top - radius, START.z), scale(stands ? vec3(0, 1, 0) : vec3(Math.sin(askew), 0, Math.cos(askew)), 3)]
  const [a, b] = [sub(middle, half), add(middle, half)]
  /** From a point to the bark, metres; negative inside. */
  const toBark = (point: Vec3): number => {
    const along = sub(b, a)
    return length(sub(point, add(a, scale(along, clamp01(dot(sub(point, a), along) / dot(along, along)))))) - radius
  }
  return { ...walkScene({ build: (world) => world.addCapsule(a, b, radius, stands ? { type: 'tree', id: 1 } : { type: 'wood' }) }), toBark }
}
export type ClimbScene = ReturnType<typeof climbScene>
