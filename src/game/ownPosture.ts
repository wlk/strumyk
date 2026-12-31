import type { Vec3 } from '../core/math'
import { STEP } from '../physics/physicsWorld'
import type { Posture } from '../player/figure'
import { roomAhead, touchedIn } from '../player/footing'
import { handlingOf, type Drawn } from '../player/handling'
import type { View } from '../player/hands'
import { eyesAt } from '../player/head'
import { swayed } from '../player/sway'
import { viewDirection, type Simulation } from './simulation'
import { Sitting } from './systems/sitting'

/** Where the player looks from: their eyes, also with the head held level, and which way. */
export interface Gaze { readonly eye: Vec3; readonly level: Vec3; readonly yaw: number; readonly pitch: number }

/** Between the last two steps. */
export const gazeOf = (sim: Simulation, yaw: number, pitch: number, alpha = 1): Gaze => {
  const level = swayed(sim.eyeAt(alpha), yaw, sim.swayAt(alpha))
  return { eye: eyesAt(level, yaw, pitch), level, yaw, pitch }
}

/** Whoever sits and looks around does not take along what they hold. */
export const viewOfHands = (sim: Simulation, eye: Vec3, yaw: number, pitch: number): View => ({ eye, direction: viewDirection(sim.get(Sitting).yawOfHands(yaw), pitch) })

/** What the body of this player does, between the last two steps. `drawn` tells where a thing appears in this picture. */
export const ownPosture = (sim: Simulation, { eye, level, yaw, pitch }: Gaze, drawn: Drawn, alpha = 1): Posture => {
  const { player, physics, hands, footwork } = sim
  const [feet, climb] = [player.feetAt(alpha), player.climbAt(alpha)]
  return {
    feet, level, yaw, pitch, motion: player.motion, grounded: player.isGrounded, stride: sim.strideAt(alpha), lunge: hands.lunge, climb, seat: player.seatAt(alpha), crouch: player.crouchAt(alpha),
    footing: footwork.footingAround(feet, player.standsOnIce), kick: footwork.swingAt(alpha), free: roomAhead(physics, level, yaw), touched: touchedIn(physics),
    ...handlingOf(hands, viewOfHands(sim, eye, yaw, pitch), drawn, (1 - alpha) * STEP, climb),
    twist: hands.twistAt(alpha), drawn: hands.drawn, stoop: hands.stoop, load: hands.load,
  }
}
