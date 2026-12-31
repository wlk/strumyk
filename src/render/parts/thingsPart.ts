import type { GameEvent } from '../../game/events'
import { Building } from '../../game/systems/building'
import type { Item } from '../../physics/physicsWorld'
import type { Drawn } from '../../player/handling'
import { spareStones } from '../../world/thingNumbers'
import { ItemRenderer } from '../objects'
import type { Frame, Studio, ViewPart } from './studio'

/** Rocks, sticks, branches, logs and the shovel. */
export class ThingsPart implements ViewPart {
  readonly objects
  private readonly items: ItemRenderer

  constructor(private readonly studio: Studio) {
    this.items = new ItemRenderer([...studio.layout.items, ...spareStones(studio.layout)])
    this.objects = [this.items.group]
  }

  /** Where things appear in this picture, for hands that hold them. */
  drawnAt(alpha: number): Drawn { return (item: Item) => this.items.poseOf(item, alpha) }

  beforeStep(): void { this.items.beforeStep(this.studio.sim.physics.nearby) }

  handle(event: GameEvent): void { if (event.type === 'splash' && event.itemId !== null) this.items.markWet(event.itemId) }

  update({ alpha, dt, env }: Frame): void {
    const { physics, snow, hands } = this.studio.sim
    const { keepsDry } = this.studio.sim.get(Building)
    this.items.update(physics.nearby, { alpha, dt, cover: (place) => (keepsDry(place) ? 0 : env.snowCover), snowOn: (id) => snow.of(id), inHand: hands.aloft }, this.studio.camera)
  }

  /** The body that holds them is not in the mirror image either: without it a stone would hover over the water. */
  mirrored(is: boolean): void { this.items.leaveOutHeld(is) }
}
