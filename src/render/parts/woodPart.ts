import { fungiOnWood } from '../../world/mushrooms'
import { createFallenWood } from '../objects'
import { createSpotDetails } from '../spotDetails'
import type { Studio, ViewPart } from './studio'

/** Fallen trunks, stumps and brush, with the fungi and sawn ends at the places of the photos 3 to 11. */
export class WoodPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror

  constructor({ layout }: Studio) {
    const details = createSpotDetails(layout.spots)
    this.objects = [createFallenWood(layout.wood, fungiOnWood(layout)), details]
    this.hiddenInMirror = [details]
  }
}
