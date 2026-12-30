import { Boulders } from '../boulders'
import type { Frame, Studio, ViewPart } from './studio'

export class BouldersPart implements ViewPart {
  readonly objects
  private readonly boulders: Boulders

  constructor({ layout }: Studio) {
    this.boulders = new Boulders(layout.boulders)
    this.objects = [this.boulders.group]
  }

  update({ sight }: Frame): void { this.boulders.assign(sight) }
  mirrored(is: boolean): void { this.boulders.showMirrored(is) }
}
