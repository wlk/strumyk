import type { Layer } from './surfaces'

/**
 * The surfaces of the ground by the names that its shader knows them by, and how many metres of ground one picture of each
 * covers. Leaves, sand and mud are as large as in the photos: tools/ground_textures.py uses the same numbers.
 */
export const GROUND_TILES = {
  CLAY: { layer: 'clay', metres: 1.1 },
  CUSHION: { layer: 'moss_cushion', metres: 0.62 },
  HUMUS: { layer: 'humus', metres: 0.8 },
  LITTER_DARK: { layer: 'litter_dark', metres: 1.55 },
  LITTER_HORNBEAM: { layer: 'litter_hornbeam', metres: 1.55 },
  LITTER_MIXED: { layer: 'litter_mixed', metres: 1.55 },
  LITTER_ORANGE: { layer: 'litter_orange', metres: 1.55 },
  LITTER_PALE: { layer: 'litter_pale', metres: 1.55 },
  MIRE: { layer: 'mire', metres: 0.95 },
  MOSS: { layer: 'moss', metres: 0.7 },
  MUD: { layer: 'mud', metres: 1.55 },
  SAND: { layer: 'sand', metres: 1.2 },
  SAND_LEAVES: { layer: 'sand_leaves', metres: 1.2 },
  SOIL: { layer: 'soil', metres: 0.8 },
  SUBSOIL: { layer: 'subsoil', metres: 0.8 },
  TRODDEN: { layer: 'litter_trodden', metres: 1.55 },
  TURF: { layer: 'turf', metres: 1 },
} as const satisfies Readonly<Record<string, { readonly layer: Layer; readonly metres: number }>>
