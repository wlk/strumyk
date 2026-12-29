import * as THREE from 'three'
import { ownPosture, type Gaze } from '../game/ownPosture'
import type { Simulation } from '../game/simulation'
import { Boots } from '../game/systems/boots'
import { Building } from '../game/systems/building'
import { clothingFor } from '../player/clothing'
import type { Drawn } from '../player/handling'
import type { Skins } from './head/skinGeometry'
import { Rehearsal, type Compile } from './rehearsal'
import { isReady } from './wardrobe'
import { WholeBody } from './wholeBody'

/** No other walker has this number: they would blink at the same moments. */
const SEED = 77

/** The player as others see them, for a camera that has left their head. Most never need it, so it is made when somebody may. */
export class SelfView {
  readonly group = new THREE.Group()
  private rehearsal: Rehearsal | null = null
  private body: WholeBody | null = null

  /** `load`: the faces come over the network. */
  constructor(private readonly load: () => Promise<Skins>, private readonly compile?: Compile) {}

  /** The player can be shown. */
  get isReady(): boolean { return this.body !== null }

  /** Makes a little of the body in every picture. */
  prepare({ environment, companions }: Pick<Simulation, 'environment' | 'companions'>): void {
    if (this.body) return
    const clothing = clothingFor(environment, companions.ownLook.chilly)
    this.rehearsal ??= new Rehearsal(this.load, this.group, [clothing], this.compile)
    const skins = this.rehearsal.step(false)
    // The weather may be another one than when all was made ready.
    if (!skins || !isReady(clothing, true, false)) return
    this.body = new WholeBody(skins, clothing, SEED)
    this.group.add(this.body.group)
  }

  /** `drawn` tells where a thing appears in this picture. */
  update(sim: Simulation, gaze: Gaze, drawn: Drawn, alpha: number, dt: number, shadow: boolean): void {
    this.body?.update(ownPosture(sim, gaze, drawn, alpha), sim.companions.ownLook, sim.get(Boots).dirt, { environment: sim.environment, dt, shadow, keepsDry: sim.get(Building).keepsDry })
  }

  dispose(): void {
    this.body?.dispose()
    this.rehearsal?.dispose()
  }
}
