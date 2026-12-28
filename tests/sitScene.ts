import { add, clamp, clamp01, dot, length, scale, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { findSeat } from '../src/player/seats'
import type { Seat } from '../src/player/sitting'
import { EAST, START, walkScene, type Moment } from './walkScene'

export interface Log {
  readonly top: number
  readonly radius?: number
  /** From where the player stands to the front of the bark, metres. Negative behind the back. */
  readonly away?: number
  /** How far it is turned away from lying straight across the way, radians. */
  readonly askew?: number
}
/** How fast somebody turns to look away from the seat, radians per second. */
const TURN = 3.5

/** A player on level ground of height 0 with a log to sit on. */
export const sitScene = ({ top, radius = 0.18, away = 0.3, askew = 0 }: Log) => {
  const middle = vec3(START.x + away + Math.sign(away) * radius, top - radius, START.z)
  const half = scale(vec3(Math.sin(askew), 0, Math.cos(askew)), 2)
  const [a, b] = [sub(middle, half), add(middle, half)]
  /** From a point to the bark, metres; negative inside. */
  const toBark = (point: Vec3): number => {
    const along = sub(b, a)
    return length(sub(point, add(a, scale(along, clamp01(dot(sub(point, a), along) / dot(along, along)))))) - radius
  }
  const scene = walkScene({ build: (world) => world.addCapsule(a, b, radius, { type: 'wood' }) })
  const { world, player, look, go } = scene
  scene.look.pitch = -0.2
  const seat = (): Seat => {
    const found = findSeat(world, player.feet, look.yaw)
    if (!found) throw new Error('There is no seat')
    return found
  }
  /** Sits down, and looks away from the seat as the game makes them do. */
  const sit = (seconds = 2.5, seen?: (moment: Moment) => void, intent: Partial<MoveIntent> = {}): Seat => {
    const found = seat()
    player.sitDown(found, turnBetween(look.yaw, found.yaw))
    go(seconds, intent, (moment) => {
      look.yaw += clamp(turnBetween(look.yaw, found.yaw), -TURN * STEP, TURN * STEP)
      seen?.(moment)
    })
    return found
  }
  return { ...scene, toBark, seat, sit }
}
export type SitScene = ReturnType<typeof sitScene>
export { EAST, START }
