import { Boulders } from '../boulders'
import type { Studio, ViewPart } from './studio'

export class BouldersPart implements ViewPart {
  readonly objects
  private readonly boulders: Boulders

  constructor(private readonly studio: Studio) {
    const { layout } = studio
    this.boulders = new Boulders(layout.boulders)
    this.objects = [this.boulders.group]
  }

  update(): void { this.boulders.assign(this.studio.camera) }
  mirrored(is: boolean): void { this.boulders.showMirrored(is) }
}
