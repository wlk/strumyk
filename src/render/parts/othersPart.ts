import { Building } from '../../game/systems/building'
import { CompanionsView } from '../companionsView'
import { loadSkins } from '../head/skinGeometry'
import type { Frame, Studio, ViewPart } from './studio'
import { ThingsPart } from './thingsPart'

/** The other players of the room. They are also seen in the water. */
export class OthersPart implements ViewPart {
  readonly objects
  readonly walkers: CompanionsView

  constructor(private readonly studio: Studio) {
    this.walkers = new CompanionsView(loadSkins, studio.compile, studio.sim.get(Building).keepsDry)
    this.objects = [this.walkers.group]
  }

  get isReady(): boolean { return this.walkers.isReady }

  update({ alpha, dt, sunny, unseen }: Frame): void { this.walkers.update(this.studio.sim, this.studio.get(ThingsPart).drawnAt(alpha), alpha, dt, sunny, unseen) }
  dispose(): void { this.walkers.dispose() }
}
