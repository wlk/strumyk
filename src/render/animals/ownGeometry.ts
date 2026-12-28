import * as THREE from 'three'
import type { Individual } from '../../sim/fauna/individual'

/** The same value for all layers of fur: more than there ever are. */
const ALL_LAYERS = 64
const OWN = 'aSelf'

/** A geometry that shares all points with others of its kind and adds what is special about one animal. */
export const ownGeometry = (common: THREE.InstancedBufferGeometry, { shade, warmth, patches, seed }: Pick<Individual, 'shade' | 'warmth' | 'patches' | 'seed'>): THREE.InstancedBufferGeometry => {
  const own = new THREE.InstancedBufferGeometry()
  for (const [name, attribute] of Object.entries(common.attributes)) own.setAttribute(name, attribute)
  own.setIndex(common.getIndex())
  own.setAttribute(OWN, new THREE.InstancedBufferAttribute(new Float32Array([shade, warmth, patches, seed]), 4, false, ALL_LAYERS))
  own.instanceCount = 1
  return own
}

/** three.js frees all buffers of a disposed geometry. The shared ones are still needed: let go of them first. */
export const disposeOwn = (geometry: THREE.InstancedBufferGeometry): void => {
  for (const name of Object.keys(geometry.attributes)) if (name !== OWN) geometry.deleteAttribute(name)
  geometry.setIndex(null)
  geometry.dispose()
}
