import { Portraits } from '../portraits'
import type { Studio, ViewPart } from './studio'

/** By then the graphics card has the shaders of the forest, most of which the pictures use as well. */
const REHEARSAL = 2

/** Pictures of the things that the player carries, for the bar at the bottom and the backpack. Nothing of it is in the forest. */
export class PortraitsPart implements ViewPart {
  private readonly portraits: Portraits
  private frame = 0

  constructor(private readonly studio: Studio) { this.portraits = new Portraits(studio.renderer) }

  update(): void { if (++this.frame === REHEARSAL) this.portraits.rehearse() }

  /** Not while a picture of the forest is being drawn. */
  async take(id: number): Promise<ImageData> {
    const thing = this.studio.sim.physics.items.get(id)
    if (!thing) throw new Error(`There is no thing with the number ${id}`)
    return this.portraits.take(thing)
  }

  dispose(): void { this.portraits.dispose() }
}
