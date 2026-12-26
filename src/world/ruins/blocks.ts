import { add, quatFromYaw, quatMultiply, rotate, vec3, type Quat, type Vec3 } from '../../core/math'
import { placeIn, type Frame, type Place } from '../site'

/** A box anywhere in the world. */
export interface Block { readonly center: Vec3; readonly half: Vec3; readonly rotation: Quat }

export type Part = 'wall' | 'stairs' | 'floor' | 'topFloor' | 'thing'
/** Something to stand on or to bump into. */
export interface Solid extends Block {
  readonly part: Part
  readonly material: 'stone' | 'planks'
  /** Things lie on the steps of a flight of stairs, but the player walks on a smooth slope along them. Without it: both. */
  readonly only?: 'player' | 'things'
}

export type StoneKind = 'stone' | 'brick' | 'slab' | 'mortar'
/** One stone of a wall, only for the picture. */
export interface Stone extends Block { readonly kind: StoneKind; /** 0..1, makes every stone different. */ readonly seed: number }

/** One plank or beam, only for the picture. It is as long as its half.z. */
export interface Board extends Block { readonly seed: number }

/** Rotation that turns x to the right of a frame and z away from its viewer. `turn` goes on from right toward away. */
export const facing = ({ yaw }: Frame, turn = 0): Quat => quatFromYaw(-(yaw + turn))
/** Turned about the axis that points away: the right side goes up. */
export const rolled = (rotation: Quat, angle: number): Quat => quatMultiply(rotation, { x: 0, y: 0, z: Math.sin(angle / 2), w: Math.cos(angle / 2) })

export const pointIn = (frame: Frame, [a, b]: Place, y: number): Vec3 => {
  const [x, z] = placeIn(frame, a, b)
  return vec3(x, y, z)
}

/** A box along the axes of a frame, between two corners. */
export const boxIn = (frame: Frame, from: readonly [a: number, y: number, b: number], to: readonly [a: number, y: number, b: number]): Block => ({
  center: pointIn(frame, [(from[0] + to[0]) / 2, (from[2] + to[2]) / 2], (from[1] + to[1]) / 2),
  half: vec3(Math.abs(to[0] - from[0]) / 2, Math.abs(to[1] - from[1]) / 2, Math.abs(to[2] - from[2]) / 2),
  rotation: facing(frame),
})

const SLOPE_THICKNESS = 0.12
/** The slope that carries the player: a plate whose upper face leads from the foot of the stairs to their head. */
export const stairSlope = (frame: Frame, foot: Place, y0: number, head: Place, y1: number, width: number): Solid => {
  const [da, db] = [head[0] - foot[0], head[1] - foot[1]]
  const [flat, rise] = [Math.hypot(da, db), y1 - y0]
  const angle = Math.atan2(rise, flat)
  const middle = pointIn(frame, [(foot[0] + head[0]) / 2, (foot[1] + head[1]) / 2], (y0 + y1) / 2)
  const rotation = rolled(facing(frame, Math.atan2(db, da)), angle)
  return {
    center: add(middle, rotate(rotation, vec3(0, -SLOPE_THICKNESS / 2, 0))), half: vec3(Math.hypot(flat, rise) / 2, SLOPE_THICKNESS / 2, width / 2), rotation,
    part: 'stairs', material: 'stone', only: 'player',
  }
}
