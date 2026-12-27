import { add, scale, vec3, type Vec3 } from '../core/math'

/** Where the eyes sit on the head, seen from the joint of the neck, and how far the neck bends ahead in a look down, metres. */
const EYES = { above: 0.1, ahead: 0.1, bend: 0.03 } as const

/** Level direction of a view. */
export const aheadOf = (yaw: number): Vec3 => vec3(-Math.sin(yaw), 0, -Math.cos(yaw))
export const rightOf = (yaw: number): Vec3 => vec3(Math.cos(yaw), 0, -Math.sin(yaw))

/** How far the head is bent down: 0 is level or up, 1 straight down. */
export const nod = (pitch: number): number => Math.max(0, -Math.sin(pitch))

/** The joint on which the head turns, right below the level eyes: it moves ahead when the head nods. */
export const jointAt = (level: Vec3, yaw: number, pitch: number): Vec3 =>
  add(level, add(scale(aheadOf(yaw), EYES.bend * nod(pitch)), vec3(0, -EYES.above, 0)))

/**
 * The eyes of somebody whose head turns on a neck: they are ahead of the spine, and they sink when the head
 * nods. Without this a look down would show the inside of the chest instead of the feet.
 * `level` is the height of the eyes above the middle of the body while looking straight ahead.
 */
export const eyesAt = (level: Vec3, yaw: number, pitch: number): Vec3 => {
  const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)]
  const ahead = EYES.ahead * cos - EYES.above * sin + EYES.bend * nod(pitch)
  const lift = EYES.above * cos + EYES.ahead * sin - EYES.above
  return add(add(level, scale(aheadOf(yaw), ahead)), vec3(0, lift, 0))
}
