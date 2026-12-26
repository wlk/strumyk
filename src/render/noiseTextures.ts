import * as THREE from 'three'
import { fbmTile, valueTile } from '../core/noiseTile'

/** Corners of the plain noise per side; must match GLSL_NOISE. */
export const NOISE_CELLS = 256
/** Coarse cells of the layered noise per side; must match GLSL_NOISE. */
export const FBM_CELLS = 64
const FBM_SIZE = 1024

const tile = (values: Float32Array, size: number, mipmaps: boolean): THREE.DataTexture => {
  const texture = new THREE.DataTexture(Uint16Array.from(values, THREE.DataUtils.toHalfFloat), size, size, THREE.RedFormat, THREE.HalfFloatType)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  texture.generateMipmaps = mipmaps
  texture.needsUpdate = true
  return texture
}

export interface NoiseTextures { readonly value: THREE.DataTexture; readonly fbm: THREE.DataTexture }

export const createNoiseTextures = (): NoiseTextures => ({
  value: tile(valueTile(NOISE_CELLS), NOISE_CELLS, false),
  fbm: tile(fbmTile(FBM_SIZE, FBM_CELLS), FBM_SIZE, true),
})
