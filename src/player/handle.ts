import { add, clamp, cross, dot, lerp, lerp3, normalize, quatFromAxis, rotate, scale, smoothstep, sub, vec3, type Vec3 } from '../core/math'
import { elbowOf, HANGING_ELBOW } from './carrying'
import { around } from './grips'
import { mixHands, type HandPose } from './handPose'
import { bend, FOREARM, signOf, UPPER_ARM, type Side } from './skeleton'

/** What is long can lie more or less askew in the palm, which spares the wrist: tangents of the angle. */
const ASKEW = { least: -0.15, most: 1.15 } as const
/** A fist holds what lies across the forearm. On something that goes on in the direction of the arm the elbow is lifted to the side: cosines of the angle between them. */
const IN_LINE = { from: 0.45, to: 0.85, elbow: vec3(1, -0.1, 0) } as const
/** From the wrist to the middle of what the hand holds, metres. */
const WRIST_TO_FIST = 0.08

/** The part of something long that a hand holds: it goes on to where the thumb points. */
export interface Handle { readonly place: Vec3; readonly toThumb: Vec3; readonly radius: number }
/** The shoulder of the arm, and where its elbow points to, seen from a body that looks ahead. Without it: down, or to the side if that is better for the wrist. */
export interface Shoulder { readonly side: Side; readonly at: Vec3; readonly yaw: number; readonly elbow?: Vec3 }

/** An arm that ends at `wrist`: direction of the forearm, and of the elbow. */
const armTo = ({ side, at, yaw, elbow: wanted }: Shoulder, wrist: Vec3, toThumb: Vec3): { readonly forearm: Vec3; readonly elbow: Vec3 } => {
  const lifted = smoothstep(IN_LINE.from, IN_LINE.to, dot(normalize(sub(wrist, at)), toThumb))
  const elbow = elbowOf(side, wanted ?? lerp3(HANGING_ELBOW, IN_LINE.elbow, lifted), yaw)
  const { joint, end } = bend(at, wrist, UPPER_ARM, FOREARM, elbow)
  return { forearm: normalize(sub(end, joint)), elbow }
}

/** A fist with the fingers in the direction of the forearm, as far as that is possible. `pressing`: see below. */
export const inLineWith = (forearm: Vec3, side: Side, { place, toThumb, radius }: Handle, pressing: Vec3): HandPose => {
  // On what goes on along the forearm the palm could be on any side. Then it is where the hand presses.
  const palm = add(scale(cross(toThumb, forearm), signOf(side)), pressing)
  const along = dot(toThumb, forearm)
  return around(side, place, toThumb, palm, radius, clamp(along / Math.sqrt(Math.max(0.01, 1 - along * along)), ASKEW.least, ASKEW.most))
}

/** A hand closed around something long, the way the arm gets there. `pressing`: a direction for the palm, more or less important by its length. */
export const handOn = (handle: Handle, shoulder: Shoulder, pressing: Vec3): HandPose => {
  const { place, toThumb } = handle
  const roughly = armTo(shoulder, sub(place, scale(normalize(sub(place, shoulder.at)), WRIST_TO_FIST)), toThumb)
  // Where the wrist really is depends on how the hand lies on the handle.
  const { forearm, elbow } = armTo(shoulder, inLineWith(roughly.forearm, shoulder.side, handle, pressing).position, toThumb)
  return { ...inLineWith(forearm, shoulder.side, handle, pressing), elbow }
}

/** How a fist lies on a handle: where the palm faces, and how much askew the handle lies in it. */
const lying = ({ rotation }: HandPose, side: Side, { toThumb }: Handle): { readonly palm: Vec3; readonly askew: number } =>
  ({ palm: rotate(rotation, vec3(-signOf(side), 0, 0)), askew: dot(toThumb, rotate(rotation, vec3(0, -1, 0))) / Math.max(0.1, dot(toThumb, rotate(rotation, vec3(0, 0, -1)))) })

/** From one way to hold a handle to another one: the fist turns around it and stays closed. */
export const turnFist = (from: HandPose, to: HandPose, side: Side, handle: Handle, t: number): HandPose => {
  const [a, b] = [lying(from, side, handle), lying(to, side, handle)]
  const angle = Math.atan2(dot(cross(a.palm, b.palm), handle.toThumb), dot(a.palm, b.palm))
  const elbow = mixHands(from, to, t).elbow
  return {
    ...around(side, handle.place, handle.toThumb, rotate(quatFromAxis(handle.toThumb, angle * t), a.palm), handle.radius, lerp(a.askew, b.askew, t)),
    ...(elbow ? { elbow } : {}),
  }
}
