import * as THREE from 'three'
import type { Ground } from '../world/ground'
import { shared } from './shaderKit'

/** The dug ground as a texture: terrain, leaves, plants and water all read it. Returns how to let go of it. */
export const bindDugMap = (ground: Ground): (() => void) => {
  const texture = new THREE.DataTexture(ground.change, ground.nz, ground.nx, THREE.RedFormat, THREE.FloatType)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  const unsubscribe = ground.onChange(() => { texture.needsUpdate = true })
  shared.uDugMap.value = texture
  shared.uDugRect.value.set(ground.minX, ground.minZ, ground.nx * ground.cell, ground.nz * ground.cell)
  return () => {
    unsubscribe()
    texture.dispose()
  }
}
