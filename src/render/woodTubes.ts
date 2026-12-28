import type { FallenWood, WoodSkin } from '../world/layout'
import { layerIndex, type Layer } from './textures'
import type { Tube } from './tubes'
import { PALE } from './woodMaterial'

const DEADWOOD = layerIndex('deadwood')
const FURROWED = layerIndex('bark_furrowed')
export const [SAWN_FACE, BROKEN_FACE] = [layerIndex('cut_wood'), layerIndex('wood_weathered')]

const SKINS: Readonly<Record<WoodSkin, Layer>> = { flaked: 'bark_flaked', smooth: 'bark_smooth', bare: 'deadwood', rotten: 'bark_furrowed', clay: 'clay', earth: 'soil', turf: 'moss' }
export const layerOf = ({ skin, moss }: FallenWood, thick: number): number => (skin ? layerIndex(SKINS[skin]) : moss > 0.55 && thick > 0.07 ? FURROWED : DEADWOOD)
/** How wet it is in dry weather. Torn earth stays damp inside. */
export const DAMP = { wood: 0.25, earth: 0.95 } as const
/** Lumps need more corners than a round trunk. */
const ROUGH_SIDES = 26

/** Even bark is not turned on a lathe: dents as a share of the thickness, and at most so many metres. Fungi sit on them and boots stand on them, so they are small. */
const DENTS = { share: 0.045, most: 0.012, from: 0.07 } as const
export const dentsOf = (thick: number): number => (thick > DENTS.from ? Math.min(DENTS.share, DENTS.most / thick) : 0)

const sidesOf = ({ rough, form }: FallenWood, thick: number): number => {
  if (rough || form === 'stump') return ROUGH_SIDES
  return thick > 0.3 ? 18 : thick > 0.1 ? 14 : thick > 0.035 ? 8 : thick > 0.006 ? 5 : 3
}

/** A piece of fallen wood as thick as bodies and water find it, too. `n` only makes it look different from the others. */
export const tubeOf = (piece: FallenWood, n: number): Tube => {
  const { nodes, form, skin, moss, torn } = piece
  // Not the first node: broken trunks begin with a splinter.
  const thick = Math.max(...nodes.map(({ r }) => r))
  const rough = piece.rough ?? (form ? dentsOf(thick) : 0)
  return {
    nodes, sides: sidesOf(piece, thick), phase: n * 1.3, rough,
    look: [layerOf(piece, thick) + (skin === 'bare' ? PALE : 0), skin === 'clay' || skin === 'earth' ? DAMP.earth : DAMP.wood, 0, moss],
    ...(torn ? { ends: BROKEN_FACE, broken: torn } : {}),
  }
}
