import { Bending } from '../../game/systems/bending'
import { bendTwigs } from '../bending'
import type { Frame, Studio, ViewPart } from './studio'

/** Twigs, leaves and plants that give way to somebody. They are drawn by others: here the shaders learn where they bend. */
export class BendingPart implements ViewPart {
  constructor(private readonly studio: Studio) {}

  update({ alpha }: Frame): void { bendTwigs(this.studio.sim.get(Bending).twigs.bendsAt(alpha)) }
  dispose(): void { bendTwigs([]) }
}
