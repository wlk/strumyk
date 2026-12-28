import { Building } from '../../game/systems/building'
import { MudView } from '../mud/mudView'
import { RoofMap } from '../mud/roofMap'
import type { Frame, Studio, ViewPart } from './studio'

/** Mud on wood and stones. */
export class MudPart implements ViewPart {
  readonly objects
  readonly view: MudView
  private readonly roof: RoofMap

  constructor({ sim }: Studio) {
    const { daub, roof } = sim.get(Building)
    this.view = new MudView(daub)
    this.roof = new RoofMap(daub, roof)
    this.objects = [this.view.group]
  }

  update({ sight, unseen }: Frame): void {
    this.view.update(sight, unseen)
    this.roof.update(sight.x, sight.z)
  }

  dispose(): void {
    this.view.dispose()
    this.roof.dispose()
  }
}
