import type * as THREE from 'three'
import { ownPosture, type Gaze } from '../game/ownPosture'
import type { Simulation } from '../game/simulation'
import { Figure } from '../player/figure'
import type { Drawn } from '../player/handling'
import type { Bone } from '../player/skeleton'
import { solesOf, type Sole } from '../player/soles'
import { PlayerBody } from './playerBody'

/** Reads what the player does from the simulation and moves the body accordingly. */
export class PlayerView {
  private readonly figure = new Figure()
  private readonly body = new PlayerBody()
  /** Both boots as they are drawn. */
  soles: readonly Sole[] = []

  get group(): THREE.Group { return this.body.group }
  placeOf(bone: Bone): THREE.Vector3 { return this.body.placeOf(bone) }

  /** `drawn` tells where a thing appears in this picture. */
  update(sim: Simulation, gaze: Gaze, drawn: Drawn, alpha: number, dt: number, shadow: boolean): void {
    this.body.wear(sim.companions.ownLook)
    const figure = this.figure.update(ownPosture(sim, gaze, drawn, alpha), dt)
    this.body.update(figure, shadow)
    this.soles = solesOf(figure)
  }

  dispose(): void { this.body.dispose() }
}
