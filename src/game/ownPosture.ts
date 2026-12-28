import type { Vec3 } from '../core/math'
import { STEP } from '../physics/physicsWorld'
import type { Posture } from '../player/figure'
import { roomAhead } from '../player/footing'
import { handlingOf, type Drawn } from '../player/handling'
import { eyesAt } from '../player/head'
import { swayed } from '../player/sway'
import { viewDirection, type Simulation } from './simulation'

/** Where the player looks from: their eyes, also with the head held level, and which way. */
export interface Gaze { readonly eye: Vec3; readonly level: Vec3; readonly yaw: number; readonly pitch: number }

/** Between the last two steps. */
export const gazeOf = (sim: Simulation, yaw: number, pitch: number, alpha = 1): Gaze => {
  const level = swayed(sim.eyeAt(alpha), yaw, sim.swayAt(alpha))
  return { eye: eyesAt(level, yaw, pitch), level, yaw, pitch }
}

/** What the body of this player does, between the last two steps. `drawn` tells where a thing appears in this picture. */
export const ownPosture = (sim: Simulation, { eye, level, yaw, pitch }: Gaze, drawn: Drawn, alpha = 1): Posture => {
  const { player, physics, hands, footwork } = sim
  const [feet, climb] = [player.feetAt(alpha), player.climbAt(alpha)]
  return {
    feet, level, yaw, pitch, motion: player.motion, grounded: player.isGrounded, stride: sim.strideAt(alpha), lunge: hands.lunge, climb, crouch: player.crouchAt(alpha),
    footing: footwork.footingAround(feet, player.standsOnIce), kick: footwork.swingAt(alpha), free: roomAhead(physics, level, yaw),
    ...handlingOf(hands, { eye, direction: viewDirection(yaw, pitch) }, drawn, (1 - alpha) * STEP, climb),
    twist: hands.twistAt(alpha), drawn: hands.drawn, stoop: hands.stoop, load: hands.load,
  }
}
