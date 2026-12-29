import { Sitting } from '../../game/systems/sitting'
import { loadSkins } from '../head/skinGeometry'
import { SelfView } from '../selfView'
import type { Frame, Studio, ViewPart } from './studio'
import { ThingsPart } from './thingsPart'

/** Whoever has been sitting for this share of the time that the forest needs to forget them may soon be seen from above, 0..1. */
const SOON = 0.3

/** The player from outside, with a head, while the camera hangs over them. They are also seen in the water then. */
export class SelfPart implements ViewPart {
  readonly objects
  readonly view: SelfView

  constructor(private readonly studio: Studio) {
    this.view = new SelfView(loadSkins, studio.compile)
    this.objects = [this.view.group]
  }

  update({ pose: { above }, alpha, dt, sunny }: Frame): void {
    const { sim } = this.studio
    if (sim.get(Sitting).stillness > SOON) this.view.prepare(sim)
    // While it is still inside the head the figure finds its posture unseen.
    if (above) this.view.update(sim, above.gaze, this.studio.get(ThingsPart).drawnAt(alpha), alpha, dt, sunny)
    if (this.view.isReady) this.view.group.visible = above?.outside === true
  }

  dispose(): void { this.view.dispose() }
}
