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
    const { textures, sim, preset } = studio
    this.view = new LitterView(textures.leaves, sim, preset.litter, preset.occlusion)
    this.objects = this.hiddenInMirror = [this.view.group]
  }

  mirrored(is: boolean): void { this.view.leaveOut(is) }
  update({ dt, pose, env }: Frame): void { this.view.update(dt, pose.eye, this.studio.get(PlayerPart).body.soles, this.studio.get(OthersPart).walkers.boots, env) }
  dispose(): void { this.view.dispose() }
}
