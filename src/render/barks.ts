import type { Species } from '../world/treeSkeleton'
import { layerIndex, type Layer } from './surfaces'

/**
 * Barks that trees of a species can have. Each tree takes one of them, so that trees of one kind that stand together differ as
 * they do in the photos: old oaks and alders with deep furrows, plates or grey lichen, hornbeams with pale lines along their
 * muscles, and now and then a white birch among the thin trunks.
 */
export const BARKS: Readonly<Record<string, readonly Layer[]>> = {
  alder: ['bark_furrowed', 'bark_plated', 'bark_furrowed'],
  beech: ['bark_smooth'],
  bentBeech: ['bark_smooth'],
  bramble: ['bark_smooth'],
  brokenBeech: ['bark_smooth'],
  bush: ['bark_smooth', 'bark_hornbeam'],
  crooked: ['bark_plated', 'bark_furrowed'],
  dogwood: ['bark_smooth'],
  elder: ['bark_lichen', 'bark_hornbeam'],
  hawthorn: ['bark_plated', 'bark_lichen'],
  hazel: ['bark_smooth', 'bark_hornbeam'],
  hornbeam: ['bark_hornbeam', 'bark_hornbeam', 'bark_smooth'],
  juniper: ['bark_plated'],
  lime: ['bark_mossy', 'bark_plated', 'bark_lichen'],
  limeCluster: ['bark_mossy', 'bark_mossy', 'bark_plated'],
  oak: ['bark_plated', 'bark_lichen', 'bark_furrowed'],
  pole: ['bark_smooth', 'bark_hornbeam', 'bark_smooth', 'bark_birch', 'bark_hornbeam'],
  sapling: ['bark_smooth', 'bark_hornbeam'],
  twinBeech: ['bark_smooth'],
  twinOak: ['bark_plated', 'bark_lichen'],
}

/** Layer of the bark of a tree. `id` is its number in the forest. */
export const barkOf = ({ name }: Species, id: number): number => {
  const barks = BARKS[name] ?? ['bark_smooth']
  return layerIndex(barks[id % barks.length]!)
}
