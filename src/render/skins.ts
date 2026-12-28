import type { ItemKind } from '../world/kinds'
import { layerIndex, type Layer } from './textures'

type Wooden = Exclude<ItemKind, 'rock' | 'shovel'>

/** What the surface of a thing can look like. Which one it is follows from its number, so it never changes. */
const SKINS: Readonly<Record<Wooden, readonly Layer[]>> = {
  stick: ['deadwood', 'bark_smooth', 'bark_furrowed', 'wood_weathered', 'bark_lichen', 'bark_hornbeam', 'bark_birch'],
  branch: ['bark_smooth', 'deadwood', 'bark_lichen', 'bark_furrowed', 'bark_flaked', 'bark_hornbeam', 'bark_plated', 'bark_birch'],
  log: ['bark_furrowed', 'deadwood', 'bark_flaked', 'bark_smooth', 'wood_weathered', 'bark_lichen', 'bark_mossy', 'bark_plated', 'bark_hornbeam', 'bark_birch'],
  bark: ['bark_furrowed', 'bark_lichen', 'bark_flaked', 'bark_mossy', 'bark_birch', 'bark_plated'],
  fungus: ['fungus'],
  moss: ['moss_cushion'],
}
const LAYERS_OF = Object.fromEntries(Object.entries(SKINS).map(([kind, names]) => [kind, names.map(layerIndex)])) as unknown as Readonly<Record<Wooden, readonly number[]>>

export const skinOf = (kind: Wooden, id: number): number => LAYERS_OF[kind][id % LAYERS_OF[kind].length]!

/** How much moss grows on it: every fourth thing has some. A cushion of moss needs no more, and a fungus sheds it. */
export const mossOn = (kind: ItemKind, id: number): number => (kind === 'moss' || kind === 'fungus' ? 0 : id % 4 === 0 ? 0.6 : 0.05)
