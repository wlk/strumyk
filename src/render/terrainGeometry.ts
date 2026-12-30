import type * as THREE from 'three'
import type { StripPoints } from '../world/terrainStrips'
import { geometryOf } from './geometry'

/** Points of the ground as the graphics card gets them. The list of triangles is shared, so it is not in here. */
export const stripGeometry = ({ position, normal, mask, cover, shade, level, litter }: StripPoints): THREE.BufferGeometry => {
  const geometry = geometryOf({ position: [position, 3], normal: [normal, 3], aMask: [mask, 4], aCover: [cover, 4], aShade: [shade, 1], aLevel: [level, 1], aLitter: [litter, 1] })
  geometry.computeBoundingSphere()
  return geometry
}
