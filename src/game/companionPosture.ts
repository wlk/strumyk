import type { Vec3 } from '../core/math'
import type { PhysicsWorld } from '../physics/physicsWorld'
import type { Posture } from '../player/figure'
import type { Footing } from '../player/foothold'
import { footingAround, roomAhead } from '../player/footing'
import type { Drawn, Handling } from '../player/handling'
import { placedAt, type HandPose } from '../player/handPose'
import type { Reach, Thing } from '../player/reach'
import type { BonePose, Side } from '../player/skeleton'
import { FIXED } from '../player/still'
import type { Companion } from './companions'
import type { WalkerPose } from './walkerPose'

interface Doing { readonly grip: HandPose; readonly thing: Thing; readonly reach: Reach | null }

/** Where the thing is that a hand is on: what goes with the hands is told with them, and wood that is pulled is where this player sees it. */
const placeOf = (physics: PhysicsWorld, { held }: WalkerPose, on: number, drawn: Drawn): BonePose | null => {
  const item = physics.items.get(on)
  // It may be too far away to exist here, or another player was faster and has it in the backpack.
  return held.find(({ id }) => id === on) ?? (item?.body.isEnabled() ? drawn(item) : null)
}

const doingOf = (physics: PhysicsWorld, pose: WalkerPose, side: Side, drawn: Drawn): Doing | null => {
  const doing = pose.hands[side]
  if (!doing) return null
  const { on, what, grip, reach } = doing
  const at = on === null ? FIXED : placeOf(physics, pose, on, drawn)
  return at && { grip: placedAt(at.position, at.rotation, grip), thing: { what, at, id: on }, reach }
}

const handlingIn = (physics: PhysicsWorld, pose: WalkerPose, drawn: Drawn): Handling => {
  const [left, right] = [doingOf(physics, pose, 'left', drawn), doingOf(physics, pose, 'right', drawn)]
  return {
    grips: { left: left?.grip ?? null, right: right?.grip ?? null }, things: { left: left?.thing ?? null, right: right?.thing ?? null },
    reaching: { left: left?.reach ?? null, right: right?.reach ?? null },
  }
}

/**
 * What the body of another player does, between the last two steps: from here on it is moved like the own one.
 * `drawn` tells where a thing appears in this picture. `footing`: what boots can stand on around feet, where
 * that is more than the solid things: the game knows the ice that carries.
 */
export const postureOf = (
  companion: Companion, physics: PhysicsWorld, drawn: Drawn, alpha: number, footing: (feet: Vec3) => Footing = (feet) => footingAround(physics, feet),
): Posture => {
  const pose = companion.poseAt(alpha)
  const { feet, yaw, pitch, motion, grounded, stride, body, lunge, kick, seat } = pose
  const level = companion.levelIn(pose, alpha)
  return {
    feet, level, yaw, pitch, motion, grounded, stride, lunge, kick, seat, climb: companion.climbIn(pose),
    footing: footing(feet), free: roomAhead(physics, level, yaw), ...body, ...handlingIn(physics, pose, drawn),
  }
}
