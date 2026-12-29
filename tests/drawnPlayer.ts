import { gazeOf, ownPosture } from '../src/game/ownPosture'
import type { Simulation } from '../src/game/simulation'
import { STEP } from '../src/physics/physicsWorld'
import { poseOf } from '../src/physics/touching'
import { Figure } from '../src/player/figure'
import type { FigurePose } from '../src/player/skeleton'

/** Draws the body of the player of a whole simulation, as the game does it. To be called after every step. */
export const drawnPlayer = (sim: Simulation): ((yaw: number, pitch: number) => FigurePose) => {
  const figure = new Figure()
  return (yaw, pitch) => figure.update(ownPosture(sim, gazeOf(sim, yaw, pitch), poseOf), STEP)
}
