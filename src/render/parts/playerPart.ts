import { PlayerView } from '../playerView'
import type { Frame, Studio, ViewPart } from './studio'
import { ThingsPart } from './thingsPart'

/** The player's own body, as far as they see it themselves. */
export class PlayerPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly body: PlayerView
  /** The camera is not in the head of the player. */
  private apart = false

  constructor(private readonly studio: Studio) {
    this.body = new PlayerView(studio.sim)
    this.objects = this.hiddenInMirror = [this.body.group]
  }

  update({ pose, alpha, dt, sunny }: Frame): void {
    this.hide(pose.apart === true || pose.above?.outside === true)
    // Below a camera that hangs over them it goes on unseen: that comes back soon.
    if (pose.apart) return
    this.body.update(this.studio.sim, pose.above?.gaze ?? pose, this.studio.get(ThingsPart).drawnAt(alpha), alpha, dt, sunny)
    this.body.showTo(this.studio.camera)
  }

  /** Only when the camera leaves the head or comes back: somebody else may have hidden the body for a reason of their own. */
  private hide(apart: boolean): void {
    if (apart === this.apart) return
    this.apart = apart
    this.body.group.visible = !apart
  }

  dispose(): void { this.body.dispose() }
}
