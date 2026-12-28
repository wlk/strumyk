import type * as THREE from 'three'
import { ownPosture, type Gaze } from '../game/ownPosture'
import type { Simulation } from '../game/simulation'
import { Boots } from '../game/systems/boots'
import { Figure } from '../player/figure'
import type { Drawn } from '../player/handling'
import { fallingOn, HoodMotion } from '../player/hood'
import type { Bone } from '../player/skeleton'
import { solesOf, type Sole } from '../player/soles'
import { PlayerBody } from './playerBody'

/** Reads what the player does from the simulation and moves the body accordingly. */
export class PlayerView {
  private readonly figure = new Figure()
  /** Players see the own hood in their shadow only. */
  private readonly hood = new HoodMotion()
  private readonly body = new PlayerBody()
  /** Both boots as they are drawn. */
  soles: readonly Sole[] = []

  get group(): THREE.Group { return this.body.group }
  placeOf(bone: Bone): THREE.Vector3 { return this.body.placeOf(bone) }

  /** `drawn` tells where a thing appears in this picture. */
  update(sim: Simulation, gaze: Gaze, drawn: Drawn, alpha: number, dt: number, shadow: boolean): void {
    const look = sim.companions.ownLook
    this.body.wear(look)
    this.body.dirty(sim.get(Boots).dirt)
    const figure = this.figure.update(ownPosture(sim, gaze, drawn, alpha), dt)
    this.body.update(figure, shadow, this.hood.update(fallingOn(figure.get('head')!.position, sim.environment), look.hood, dt))
    this.soles = solesOf(figure)
  }

  dispose(): void { this.body.dispose() }
}
