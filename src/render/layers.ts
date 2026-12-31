import type * as THREE from 'three'

/**
 * Who sees what. Layer 0 is for everybody. Trees around the player are there twice: as finely as eyes see them, and with all branches but few
 * corners for whoever sees them small. In the distance one of each does for all. What is outside of the picture may still throw a shadow into it.
 */
const [SIMPLE, FINE, DISTANT, SHADE] = [1, 2, 3, 4] as const

export const LAYERS = { everybody: 0, simple: SIMPLE, fine: FINE, distant: DISTANT, shade: SHADE } as const
export const SEEN_BY = {
  eyes: [FINE, DISTANT],
  shadowsNear: [FINE, SHADE],
  shadowsFar: [SIMPLE, DISTANT],
  water: [SIMPLE, DISTANT],
} as const

/** Of the copies in a mesh the eyes draw the first `seen`, the sun the first `size`, and the water the first `mirrored`: those that somebody else needs as well come first. */
export interface Shares { seen: number; size: number; mirrored: number }

/** Lets every viewer of a mesh draw their share of it. */
export const drawShares = (mesh: THREE.InstancedMesh, shares: Readonly<Shares>): void => {
  mesh.onBeforeRender = (_renderer, _scene, camera) => { mesh.count = camera.layers.isEnabled(LAYERS.fine) ? shares.seen : shares.mirrored }
  mesh.onBeforeShadow = () => { mesh.count = shares.size }
}

/** A mesh with nothing to see for the eyes would still cost them a call: then it is there only for whoever sees something of it. */
export const settleFor = (mesh: THREE.InstancedMesh, { seen }: Readonly<Shares>): void => {
  mesh.layers.set(SIMPLE)
  mesh.layers.enable(seen > 0 ? FINE : SHADE)
}

/** Puts copy number `from` of a mesh in the place of number `to`. `each`: buffers with so many numbers for every copy. */
export const moveCopy = (buffers: readonly THREE.InstancedBufferAttribute[], from: number, to: number): void => {
  for (const { array, itemSize } of buffers) (array as Float32Array).copyWithin(to * itemSize, from * itemSize, (from + 1) * itemSize)
}
