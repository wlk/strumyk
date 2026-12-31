/**
 * The surfaces from the photos. Names are files in public/textures, which tools/build_textures.py makes. The numbers say how
 * deep the relief of each is: from its lowest to its highest point, as a share of the width of the picture.
 */
export const RELIEF_DEPTH = {
  bark_birch: 0.0041,
  bark_flaked: 0.0035,
  bark_furrowed: 0.0048,
  bark_hornbeam: 0.005,
  bark_lichen: 0.007,
  bark_mossy: 0.0044,
  bark_plated: 0.007,
  bark_smooth: 0.0024,
  clay: 0.0095,
  cut_wood: 0.0022,
  deadwood: 0.0044,
  fungus: 0.0025,
  humus: 0.0036,
  litter_dark: 0.0033,
  litter_hornbeam: 0.0037,
  litter_mixed: 0.0038,
  litter_orange: 0.0039,
  litter_pale: 0.0039,
  litter_trodden: 0.0028,
  mire: 0.0056,
  moss: 0.0034,
  moss_cushion: 0.0051,
  mud: 0.0032,
  rock: 0.005,
  sand: 0.0031,
  sand_leaves: 0.0037,
  soil: 0.0085,
  subsoil: 0.0085,
  turf: 0.006,
  wood_weathered: 0.0043,
} as const

export type Layer = keyof typeof RELIEF_DEPTH

/** Order of the layers in the texture arrays. */
export const LAYERS = Object.keys(RELIEF_DEPTH) as readonly Layer[]
export const layerIndex = (name: Layer): number => LAYERS.indexOf(name)

/** Bytes for a pixel: colour and height, and the slope along both edges. */
export const PIXEL = { albedo: 4, relief: 2 } as const
/** Smaller versions for the distance add a third. */
const MIPMAPS = 4 / 3

/** Graphics memory that all surfaces take, bytes. */
export const surfaceMemory = (size: number, reliefSize: number): number =>
  LAYERS.length * (size * size * PIXEL.albedo + reliefSize * reliefSize * PIXEL.relief) * MIPMAPS
