import * as THREE from 'three'
import { LEAF_ATLAS } from '../config/leafAtlas'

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

/** Which photo leaves go on twigs: hanging beech leaves, not the grey ones from the ground. */
const SPRAY_LEAVES = [0, 1, 2, 4, 5] as const
const { cell: CELL, columns: COLUMNS } = LEAF_ATLAS

/**
 * Twigs with leaves for the trees. Red holds the brightness of the photographed leaf and green a
 * random number per leaf: the shader adds the colour of the season.
 */
const makeSprays = (leaves: ImageBitmap): THREE.Texture => {
  const size = 512
  const canvas = new OffscreenCanvas(size * 4, size)
  const context = canvas.getContext('2d')!
  let seed = 5
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const tones = Array.from({ length: 12 }, (_, n) => {
    const tile = new OffscreenCanvas(CELL, CELL)
    const c = tile.getContext('2d', { willReadFrequently: true })!
    const cell = SPRAY_LEAVES[n % SPRAY_LEAVES.length]!
    c.drawImage(leaves, (cell % COLUMNS) * CELL, Math.floor(cell / COLUMNS) * CELL, CELL, CELL, 0, 0, CELL, CELL)
    const image = c.getImageData(0, 0, CELL, CELL)
    const d = image.data
    let mean = 0
    for (let i = 0; i < d.length; i += 4) mean += d[i]! * 0.4 + d[i + 1]! * 0.5 + d[i + 2]! * 0.1
    mean /= d.length / 4
    for (let i = 0; i < d.length; i += 4) {
      const y = ((i / 4 / CELL) | 0) / CELL
      const x = ((i / 4) % CELL) / CELL
      const vein = Math.abs(x - 0.5) < 0.012 ? -20 : Math.sin((y * 1.4 + Math.abs(x - 0.5)) * 60) * 7
      d[i] = 128 + (d[i]! * 0.4 + d[i + 1]! * 0.5 + d[i + 2]! * 0.1 - mean) * 0.9 + vein
      d[i + 1] = Math.floor((n / 11) * 255)
      d[i + 2] = 0
    }
    c.putImageData(image, 0, 0)
    return tile
  })
  for (let s = 0; s < 4; s++) {
    context.save()
    context.beginPath()
    context.rect(s * size, 0, size, size)
    context.clip()
    context.translate(s * size + size / 2, size)
    // Crown twigs are full; the last two are the thin beech twigs that keep a few leaves.
    const sparse = s >= 2
    const count = [46, 54, 9, 6][s]!
    context.strokeStyle = 'rgb(46,20,255)'
    context.lineWidth = 3.5
    context.beginPath()
    context.moveTo(0, 0)
    context.quadraticCurveTo(20, -size * 0.45, -8, -size * 0.93)
    context.stroke()
    for (let i = 0; i < count; i++) {
      const t = 0.1 + (0.86 * (i + random() * 0.6)) / count
      const side = i % 2 ? 1 : -1
      const length = size * (sparse ? 0.2 + random() * 0.09 : 0.125 + random() * 0.05) * (1.1 - t * 0.35)
      const reach = sparse ? 0 : side * size * 0.36 * Math.sin(Math.PI * (0.18 + t * 0.7)) * random()
      context.save()
      context.translate(Math.sin(t * 3) * 14 + reach, -t * size * 0.93 - Math.abs(reach) * 0.25)
      context.rotate(sparse ? side * (0.7 + random() * 1.5) : side * (0.75 + random() * 0.65) * (1.15 - t * 0.7))
      context.drawImage(tones[Math.floor(random() * tones.length)]!, -length * 0.31, -length, length * 0.62, length)
      context.restore()
    }
    context.restore()
  }
  const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement)
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = 4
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
