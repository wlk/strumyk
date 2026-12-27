import type * as THREE from 'three'
import { vec3 } from '../core/math'
import { viewDirection, type Simulation } from '../game/simulation'
import { FILTER, STEP } from '../physics/physicsWorld'
import { Figure } from '../player/figure'
import { footingAround } from '../player/footing'
import { handlingOf, type Drawn } from '../player/handling'
import { aheadOf } from '../player/head'
import type { Bone } from '../player/skeleton'
import type { Pose } from './gameView'
import { PlayerBody } from './playerBody'

/** From the eyes down to the hands, and how far ahead they need room, metres. */
const HANDS = { below: 0.28, ahead: 0.75 } as const
/** Reads what the player does from the simulation and moves the body accordingly. */
export class PlayerView {
  private readonly figure = new Figure()
  private readonly body = new PlayerBody()

  get group(): THREE.Group { return this.body.group }
  placeOf(bone: Bone): THREE.Vector3 { return this.body.placeOf(bone) }

  /** `drawn` tells where a thing appears in this picture. */
  update(sim: Simulation, { eye, level, yaw, pitch }: Pose, drawn: Drawn, alpha: number, dt: number, shadow: boolean): void {
    const { player, physics, hands } = sim
    const [feet, climb] = [player.feetAt(alpha), player.climbAt(alpha)]
    const free = physics.castRay(vec3(level.x, level.y - HANDS.below, level.z), aheadOf(yaw), HANDS.ahead, FILTER.solid)
    this.body.update(this.figure.update({
      feet, level, yaw, pitch, motion: player.motion, grounded: player.isGrounded, stride: sim.strideAt(alpha), lunge: hands.lunge, climb, crouch: player.crouchAt(alpha),
      footing: footingAround(physics, feet), kick: sim.footwork.swingAt(alpha), free: free?.distance ?? HANDS.ahead,
      ...handlingOf(hands, { eye, direction: viewDirection(yaw, pitch) }, drawn, (1 - alpha) * STEP, climb),
      twist: hands.twistAt(alpha), drawn: hands.drawn, stoop: hands.stoop, load: hands.load,
    }, dt), shadow)
  }

  dispose(): void { this.body.dispose() }
}
