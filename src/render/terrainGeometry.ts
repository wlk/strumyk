import * as THREE from 'three'
import type { StripPoints } from '../world/terrainStrips'

/** Points of the ground as the graphics card gets them. The list of triangles is shared, so it is not in here. */
export const geometryOf = ({ position, normal, mask, cover, shade, level }: StripPoints): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setAttribute('aMask', new THREE.BufferAttribute(mask, 4, true))
  geometry.setAttribute('aCover', new THREE.BufferAttribute(cover, 4, true))
  geometry.setAttribute('aShade', new THREE.BufferAttribute(shade, 1))
  geometry.setAttribute('aLevel', new THREE.BufferAttribute(level, 1))
  geometry.computeBoundingSphere()
  return geometry
}
