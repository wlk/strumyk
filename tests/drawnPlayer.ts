import { viewDirection, type Simulation } from '../src/game/simulation'
import { STEP } from '../src/physics/physicsWorld'
import { Figure } from '../src/player/figure'
import { footingAround } from '../src/player/footing'
import { handlingOf } from '../src/player/handling'
import { eyesAt } from '../src/player/head'
import type { FigurePose } from '../src/player/skeleton'

/** Draws the body of the player of a whole simulation, as the game does it. To be called after every step. */
export const drawnPlayer = (sim: Simulation): ((yaw: number, pitch: number) => FigurePose) => {
  const { player, physics, hands, footwork } = sim
  const figure = new Figure()
  return (yaw, pitch) => {
    const [feet, level, climb] = [player.feetAt(1), sim.eyeAt(1), player.climbAt()]
    const view = { eye: eyesAt(level, yaw, pitch), direction: viewDirection(yaw, pitch) }
    return figure.update({
      feet, level, yaw, pitch, motion: player.motion, grounded: player.isGrounded, stride: sim.stride, climb, crouch: player.crouchAt(),
      footing: footingAround(physics, feet), kick: footwork.swingAt(), free: 2,
      ...handlingOf(hands, view, ({ body }) => ({ position: body.translation(), rotation: body.rotation() }), 0, climb),
      lunge: hands.lunge, twist: hands.twistAt(), drawn: hands.drawn, stoop: hands.stoop, load: hands.load,
    }, STEP)
  }
}
