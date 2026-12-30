import * as THREE from 'three'
import { fungiOnWood } from '../../world/mushrooms'
import { createFallenWood } from '../objects'
import { createSpotDetails } from '../spotDetails'
import type { Frame, Studio, ViewPart } from './studio'

/** The water shows no fallen wood that is further away, metres. There waves are higher in the picture than a trunk is thick, and it would be a fifth of all that is drawn. */
const FAR_IN_WATER = 80

/** Fallen trunks, stumps and brush, with the fungi and sawn ends at the places of the photos 3 to 11. */
export class WoodPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly wood
  private readonly eye = new THREE.Vector3()

  constructor({ layout }: Studio) {
    const details = createSpotDetails(layout.spots)
    this.wood = createFallenWood(layout.wood, fungiOnWood(layout))
    this.objects = [...this.wood, details]
    this.hiddenInMirror = [details]
  }

  update({ pose: { eye } }: Frame): void { this.eye.copy(eye) }

  mirrored(is: boolean): void {
    for (const stretch of this.wood) stretch.visible = !is || stretch.geometry.boundingSphere!.distanceToPoint(this.eye) < FAR_IN_WATER
  }
}
