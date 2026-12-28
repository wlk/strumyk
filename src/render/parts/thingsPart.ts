import type { GameEvent } from '../../game/events'
import type { Item } from '../../physics/physicsWorld'
import type { Drawn } from '../../player/handling'
import { isSheltered } from '../../world/daylight'
import { ItemRenderer } from '../objects'
import type { Frame, Studio, ViewPart } from './studio'

/** Rocks, sticks, branches, logs and the shovel. */
export class ThingsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly items: ItemRenderer

  constructor(private readonly studio: Studio) {
    this.items = new ItemRenderer(studio.layout.items)
    this.objects = this.hiddenInMirror = [this.items.group]
  }

  /** Where things appear in this picture, for hands that hold them. */
  drawnAt(alpha: number): Drawn { return (item: Item) => this.items.poseOf(item, alpha) }

  beforeStep(): void { this.items.beforeStep(this.studio.sim.physics.nearby) }

  handle(event: GameEvent): void { if (event.type === 'splash' && event.itemId !== null) this.items.markWet(event.itemId) }

  update({ alpha, dt, env, sight }: Frame): void {
    const { physics, snow } = this.studio.sim
    this.items.update(physics.nearby, { alpha, dt, cover: (place) => (isSheltered(place) ? 0 : env.snowCover), snowOn: (id) => snow.of(id) }, sight)
  }
}
