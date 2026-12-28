import { PlayerView } from '../playerView'
import type { Frame, Studio, ViewPart } from './studio'
import { ThingsPart } from './thingsPart'

/** The player's own body, as far as they see it themselves. */
export class PlayerPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly body = new PlayerView()

  constructor(private readonly studio: Studio) { this.objects = this.hiddenInMirror = [this.body.group] }

  update({ pose, alpha, dt, sunny }: Frame): void { this.body.update(this.studio.sim, pose, this.studio.get(ThingsPart).drawnAt(alpha), alpha, dt, sunny) }
  dispose(): void { this.body.dispose() }
}
