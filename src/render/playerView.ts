import type * as THREE from 'three'
import { ownPosture, type Gaze } from '../game/ownPosture'
import type { Simulation } from '../game/simulation'
import { Boots } from '../game/systems/boots'
import { clothingFor } from '../player/clothing'
import { Dressing } from '../player/dressing'
import { Figure } from '../player/figure'
import { Building } from '../game/systems/building'
import type { Drawn } from '../player/handling'
import type { Bone } from '../player/skeleton'
import { solesOf, type Sole } from '../player/soles'
import { PlayerBody } from './playerBody'

/** Reads what the player does from the simulation and moves the body accordingly. */
export class PlayerView {
  private readonly figure = new Figure()
  /** Players see the own hat and hood in their shadow only. */
  private readonly dressing = new Dressing()
  private readonly body: PlayerBody
  /** Both boots as they are drawn. */
  soles: readonly Sole[] = []

  constructor({ environment, companions }: Pick<Simulation, 'environment' | 'companions'>) {
    this.body = new PlayerBody(null, clothingFor(environment, companions.ownLook.chilly))
  }

  get group(): THREE.Group { return this.body.group }
  placeOf(bone: Bone): THREE.Vector3 { return this.body.placeOf(bone) }

  /** `drawn` tells where a thing appears in this picture. */
  update(sim: Simulation, gaze: Gaze, drawn: Drawn, alpha: number, dt: number, shadow: boolean): void {
    const look = sim.companions.ownLook
    this.body.dirty(sim.get(Boots).dirt)
    const figure = this.figure.update(ownPosture(sim, gaze, drawn, alpha), dt)
    const { clothing, hood } = this.dressing.update(sim.environment, figure.get('head')!.position, look, dt, sim.get(Building).keepsDry)
    this.body.wear(look, clothing)
    this.body.update(figure, shadow, hood)
    this.soles = solesOf(figure)
  }

  /** To be called after `update`. */
  showTo(camera: THREE.PerspectiveCamera): void { this.body.showTo(camera) }

  dispose(): void { this.body.dispose() }
}
