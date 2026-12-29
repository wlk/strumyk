import { inLanes } from '../core/lanes'
import { greysOf, slopesOf, withHeights } from './reliefMaps'
import { LAYERS, PIXEL, RELIEF_DEPTH, type Layer } from './surfaces'

// This also runs in a worker: neither three.js nor the page may come in here.

/** Pixels along the edges of the pictures of colours and of slopes. */
export interface SurfaceSizes { readonly textureSize: number; readonly reliefSize: number }
/** `folder`: where the pictures are, as a whole address. A worker lies elsewhere than the page. */
export interface SurfaceOrder { readonly sizes: SurfaceSizes; readonly folder: string }
/** All surfaces, one behind the other: their colours with the heights as the fourth value, and how they lean along u and v. */
export interface SurfacePixels { readonly albedo: Uint8Array<ArrayBuffer>; readonly relief: Uint8Array<ArrayBuffer> }

/** So many surfaces are unpacked at a time: the pictures of all of them would fill 240 MB, and phones close pages that take so much. */
const AT_ONCE = 6

const loadFile = async (address: string): Promise<Blob> => {
  const response = await fetch(address)
  if (!response.ok) throw new Error(`Texture ${address.split('/').at(-1)} could not be loaded (${response.status})`)
  return response.blob()
}
const unpack = (file: Blob): Promise<ImageBitmap> => createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
export const loadImage = async (address: string): Promise<ImageBitmap> => unpack(await loadFile(address))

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

/** Chrome lets the first drawing in a worker wait until the page is free. So it is done before the page has anything to do. */
export const tryDrawing = async (): Promise<void> => { readerOf(1)(await createImageBitmap(new ImageData(1, 1))) }

/**
 * The files of a surface. All of them are asked for at once: in a worker, Firefox and Safari only ask while the page is free. Packed they are
 * small.
 */
const filesOf = (folder: string) => LAYERS.map((name) => {
  const files = Promise.all([loadFile(`${folder}${name}.avif`), loadFile(`${folder}${name}_h.avif`)])
  // Whoever waits for them hears what went wrong, and that is one after the other.
  files.catch(() => undefined)
  return files
})

/** Loads the pictures of all surfaces and works out what the shaders read. */
export const unpackSurfaces = async ({ sizes: { textureSize: size, reliefSize }, folder }: SurfaceOrder): Promise<SurfacePixels> => {
  const [colors, slopes] = [size * size * PIXEL.albedo, reliefSize * reliefSize * PIXEL.relief]
  const pixels = { albedo: new Uint8Array(colors * LAYERS.length), relief: new Uint8Array(slopes * LAYERS.length) }
  const read = readerOf(size)
  const readRelief = reliefSize === size ? read : readerOf(reliefSize)
  const files = filesOf(folder)
  await inLanes(LAYERS, AT_ONCE, async (name: Layer, layer) => {
    const [picture, relief] = await Promise.all((await files[layer]!).map(unpack)) as [ImageBitmap, ImageBitmap]
    const heights = greysOf(read(relief))
    pixels.albedo.set(withHeights(read(picture), heights), layer * colors)
    pixels.relief.set(slopesOf(readRelief === read ? heights : greysOf(readRelief(relief)), reliefSize, RELIEF_DEPTH[name]), layer * slopes)
    picture.close()
    relief.close()
  })
  return pixels
}
