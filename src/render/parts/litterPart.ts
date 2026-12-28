import { LitterView } from '../litterView'
import { OthersPart } from './othersPart'
import { PlayerPart } from './playerPart'
import type { Frame, Studio, ViewPart } from './studio'

/** The leaves around the player, which move when boots go through them. */
export class LitterPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly view: LitterView

  constructor(private readonly studio: Studio) {
    this.view = new LitterView(studio.textures.leaves, studio.sim, studio.preset.litter)
    this.objects = this.hiddenInMirror = [this.view.group]
  }

  update({ dt, pose, env }: Frame): void { this.view.update(dt, pose.eye, this.studio.get(PlayerPart).body.soles, this.studio.get(OthersPart).walkers.boots, env) }
  dispose(): void { this.view.dispose() }
}
