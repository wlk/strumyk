import type * as THREE from 'three'
import { fbmTile, valueTile } from '../core/noiseTile'
import { tileOf } from './dataTextures'

/** Corners of the plain noise per side; must match GLSL_NOISE. */
export const NOISE_CELLS = 256
/** Coarse cells of the layered noise per side; must match GLSL_NOISE. */
export const FBM_CELLS = 64
const FBM_SIZE = 1024

export interface NoiseTextures { readonly value: THREE.DataTexture; readonly fbm: THREE.DataTexture }

export const createNoiseTextures = (): NoiseTextures => ({
  value: tileOf(valueTile(NOISE_CELLS), NOISE_CELLS, false),
  fbm: tileOf(fbmTile(FBM_SIZE, FBM_CELLS), FBM_SIZE, true),
})
