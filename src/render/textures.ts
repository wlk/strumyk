import * as THREE from 'three'
import { makeSprays } from './sprays'
import { SurfaceBench } from './surfaceBench'
import { loadImage, type SurfacePixels, type SurfaceSizes } from './surfacePixels'
import { LAYERS } from './surfaces'

export { layerIndex, type Layer } from './surfaces'

export interface GameTextures {
  /** Colours of all surfaces, with their heights as the fourth value. */
  readonly albedo: THREE.DataArrayTexture
  /** How all surfaces lean along u and v. */
  readonly relief: THREE.DataArrayTexture
  readonly leaves: THREE.Texture
  readonly sprays: THREE.Texture
}

/** Pictures on their way to the game. */
export interface TextureOrder { readonly sizes: SurfaceSizes; readonly surfaces: Promise<SurfacePixels>; readonly leaves: Promise<ImageBitmap> }

const folder = (): string => new URL(`${import.meta.env.BASE_URL}textures/`, document.baseURI).href

/** Has all pictures brought. This may be long before anybody can draw them. */
export const orderTextures = ({ textureSize, reliefSize }: SurfaceSizes, bench = new SurfaceBench()): TextureOrder => {
  const sizes = { textureSize, reliefSize }
  const order = { sizes, surfaces: bench.unpack({ sizes, folder: folder() }), leaves: loadImage(`${folder()}leaves.webp`) }
  // Whoever unpacks the order hears what went wrong. Browsers would complain that nobody listens until then.
  for (const part of [order.surfaces, order.leaves]) part.catch(() => undefined)
  return order
}

const arrayTexture = (data: Uint8Array<ArrayBuffer>, size: number, format: THREE.PixelFormat, colorSpace: string, anisotropy: number): THREE.DataArrayTexture => {
  const texture = new THREE.DataArrayTexture(data, size, size, LAYERS.length)
  texture.format = format
  texture.type = THREE.UnsignedByteType
  texture.colorSpace = colorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  // The graphics card has them now, and nobody reads these pixels again: 189 MB at the best quality. When the card is taken away, the
  // new view orders new ones.
  texture.onUpdate = () => { texture.image = { ...texture.image, data: null } }
  texture.needsUpdate = true
  return texture
}

/** Waits for an order and makes textures of it. */
export const texturesOf = async ({ sizes, surfaces, leaves }: TextureOrder, anisotropy: number): Promise<GameTextures> => {
  const [{ albedo, relief }, picture] = await Promise.all([surfaces, leaves])
  const leafTexture = new THREE.Texture(picture)
  leafTexture.colorSpace = THREE.SRGBColorSpace
  leafTexture.anisotropy = 4
  leafTexture.flipY = false
  leafTexture.needsUpdate = true
  return {
    albedo: arrayTexture(albedo, sizes.textureSize, THREE.RGBAFormat, THREE.SRGBColorSpace, anisotropy),
    relief: arrayTexture(relief, sizes.reliefSize, THREE.RGFormat, THREE.NoColorSpace, anisotropy),
    leaves: leafTexture, sprays: makeSprays(picture),
  }
}
