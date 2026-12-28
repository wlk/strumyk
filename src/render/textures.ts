import * as THREE from 'three'
import { makeSprays } from './sprays'

/** Order of the layers in the texture arrays. Names are files in public/textures. */
export const LAYERS = [
  'litter_a', 'litter_b', 'soil', 'sand', 'moss', 'bark_furrowed', 'bark_mossy', 'bark_smooth', 'deadwood', 'rock',
  'litter_c', 'clay', 'moss_cushion', 'bark_lichen', 'bark_flaked', 'wood_weathered', 'cut_wood', 'fungus',
] as const
export type Layer = (typeof LAYERS)[number]
export const layerIndex = (name: Layer): number => LAYERS.indexOf(name)

export interface GameTextures {
  readonly albedo: THREE.DataArrayTexture
  readonly relief: THREE.DataArrayTexture
  readonly leaves: THREE.Texture
  readonly sprays: THREE.Texture
}

const BASE = `${import.meta.env.BASE_URL}textures/`

const loadImage = async (name: string): Promise<ImageBitmap> => {
  const response = await fetch(`${BASE}${name}.webp`)
  if (!response.ok) throw new Error(`Texture ${name} could not be loaded (${response.status})`)
  return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}

const pixels = (image: ImageBitmap, size: number): Uint8ClampedArray => {
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('2D canvas is not available')
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, size, size)
  return context.getImageData(0, 0, size, size).data
}

const arrayTexture = async (names: readonly string[], size: number, srgb: boolean, anisotropy: number): Promise<THREE.DataArrayTexture> => {
  const data = new Uint8Array(size * size * 4 * names.length)
  await Promise.all(names.map(async (name, layer) => {
    const image = await loadImage(name)
    data.set(pixels(image, size), layer * size * size * 4)
    // Phones run out of memory if all large pictures stay open until the last one is there.
    image.close()
  }))
  const texture = new THREE.DataArrayTexture(data, size, size, names.length)
  texture.format = THREE.RGBAFormat
  texture.type = THREE.UnsignedByteType
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

export const loadTextures = async (size: number, anisotropy: number): Promise<GameTextures> => {
  const [albedo, relief, leaves] = await Promise.all([
    arrayTexture(LAYERS, size, true, anisotropy),
    arrayTexture(LAYERS.map((name) => `${name}_n`), size, false, anisotropy),
    loadImage('leaves'),
  ])
  const leafTexture = new THREE.Texture(leaves)
  leafTexture.colorSpace = THREE.SRGBColorSpace
  leafTexture.anisotropy = 4
  leafTexture.flipY = false
  leafTexture.needsUpdate = true
  return { albedo, relief, leaves: leafTexture, sprays: makeSprays(leaves) }
}
