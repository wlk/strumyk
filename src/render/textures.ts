import * as THREE from 'three'
import { inLanes } from '../core/lanes'
import { greysOf, slopesOf, withHeights } from './reliefMaps'
import { makeSprays } from './sprays'
import { LAYERS, PIXEL, RELIEF_DEPTH, type Layer } from './surfaces'

export { layerIndex, type Layer } from './surfaces'

/** Pixels along the edges of the pictures of colours and of slopes. */
export interface SurfaceSizes { readonly textureSize: number; readonly reliefSize: number }

export interface GameTextures {
  /** Colours of all surfaces, with their heights as the fourth value. */
  readonly albedo: THREE.DataArrayTexture
  /** How all surfaces lean along u and v. */
  readonly relief: THREE.DataArrayTexture
  readonly leaves: THREE.Texture
  readonly sprays: THREE.Texture
}

const BASE = `${import.meta.env.BASE_URL}textures/`
/** So many surfaces are unpacked at a time: the pictures of all of them would fill 240 MB, and phones close pages that take so much. */
const AT_ONCE = 6

const loadImage = async (file: string): Promise<ImageBitmap> => {
  const response = await fetch(`${BASE}${file}`)
  if (!response.ok) throw new Error(`Texture ${file} could not be loaded (${response.status})`)
  return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}

type Reader = (image: ImageBitmap) => Uint8ClampedArray

/** Reads pictures with so many pixels along each edge, all of them through one canvas: phones take unused ones away late. */
const readerOf = (size: number): Reader => {
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('2D canvas is not available')
  context.imageSmoothingQuality = 'high'
  // Each picture takes the place of the one before, also along its edges.
  context.globalCompositeOperation = 'copy'
  return (image) => {
    context.drawImage(image, 0, 0, size, size)
    return context.getImageData(0, 0, size, size).data
  }
}

/** Colours with heights, and the slopes of the relief. */
interface Surface { readonly albedo: Uint8ClampedArray; readonly relief: Uint8Array }

const loadSurface = async (name: Layer, read: Reader, readRelief: Reader, reliefSize: number): Promise<Surface> => {
  const [colors, relief] = await Promise.all([loadImage(`${name}.avif`), loadImage(`${name}_h.avif`)])
  const heights = greysOf(read(relief))
  const surface = {
    albedo: withHeights(read(colors), heights),
    relief: slopesOf(readRelief === read ? heights : greysOf(readRelief(relief)), reliefSize, RELIEF_DEPTH[name]),
  }
  colors.close()
  relief.close()
  return surface
}

const arrayTexture = (data: Uint8Array, size: number, format: THREE.PixelFormat, colorSpace: string, anisotropy: number): THREE.DataArrayTexture => {
  const texture = new THREE.DataArrayTexture(data, size, size, LAYERS.length)
  texture.format = format
  texture.type = THREE.UnsignedByteType
  texture.colorSpace = colorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

const loadSurfaces = async ({ textureSize: size, reliefSize }: SurfaceSizes, anisotropy: number): Promise<Pick<GameTextures, 'albedo' | 'relief'>> => {
  const [colors, slopes] = [size * size * PIXEL.albedo, reliefSize * reliefSize * PIXEL.relief]
  const [albedo, relief] = [new Uint8Array(colors * LAYERS.length), new Uint8Array(slopes * LAYERS.length)]
  const read = readerOf(size)
  const readRelief = reliefSize === size ? read : readerOf(reliefSize)
  await inLanes(LAYERS, AT_ONCE, async (name, layer) => {
    const surface = await loadSurface(name, read, readRelief, reliefSize)
    albedo.set(surface.albedo, layer * colors)
    relief.set(surface.relief, layer * slopes)
  })
  return {
    albedo: arrayTexture(albedo, size, THREE.RGBAFormat, THREE.SRGBColorSpace, anisotropy),
    relief: arrayTexture(relief, reliefSize, THREE.RGFormat, THREE.NoColorSpace, anisotropy),
  }
}

export const loadTextures = async (sizes: SurfaceSizes, anisotropy: number): Promise<GameTextures> => {
  const [surfaces, leaves] = await Promise.all([loadSurfaces(sizes, anisotropy), loadImage('leaves.webp')])
  const leafTexture = new THREE.Texture(leaves)
  leafTexture.colorSpace = THREE.SRGBColorSpace
  leafTexture.anisotropy = 4
  leafTexture.flipY = false
  leafTexture.needsUpdate = true
  return { ...surfaces, leaves: leafTexture, sprays: makeSprays(leaves) }
}
