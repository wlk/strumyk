import { LeafFallView } from '../leafFallView'
import { LitterPart } from './litterPart'
import { OthersPart } from './othersPart'
import { PlayerPart } from './playerPart'
import type { Frame, Studio, ViewPart } from './studio'
import { WaterPart } from './waterPart'

/** The ring around a leaf that comes down on the water. */
const RING = 0.16

/** Leaves that fall from the trees. */
export class LeafFallPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly view: LeafFallView

  constructor(private readonly studio: Studio) {
    const { textures, sim, preset } = studio
    this.view = new LeafFallView(textures.leaves, sim, preset.leafFall,
      (x, z) => studio.get(LitterPart).view.loftSeen(x, z), (x, z) => studio.get(WaterPart).surface.addRing(x, z, RING))
    this.objects = this.hiddenInMirror = [this.view.mesh]
  }

  update({ dt, pose, env }: Frame): void { this.view.update(dt, pose.eye, this.studio.get(PlayerPart).body.soles, this.studio.get(OthersPart).walkers.boots, env) }
}
