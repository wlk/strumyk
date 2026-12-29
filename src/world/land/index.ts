import type { Layout } from '../layout'
import { roomFor } from '../spots/room'
import type { Occupies } from '../spots'
import { TreeIndex } from '../woods'
import { placeCrags } from './crags'
import { strewLand } from './loose'
import { besideBoulders, besideThings } from './room'
import { layTimber } from './timber'
import { numbered, plantLand, standingOnLand } from './trees'

type Land = Pick<Layout, 'boulders' | 'items' | 'trees' | 'wood'>

/**
 * What lies and grows on the land beside the valley. Everything along the stream was there first and stays as it is: `trees` are
 * those of the whole forest until now, `boulders` and `items` what lies there, and the numbers of new things go on after them.
 */
export const createLand = ({ trees, boulders: stones, items }: Omit<Land, 'wood'>, isReserved: Occupies, seed: number): Land => {
  const own = (n: number): number => seed * 6011 + n * 101
  const [besideOldStone, besideItem] = [besideBoulders(stones), besideThings(items)]
  const isTaken: Occupies = (x, z, size) => isReserved(x, z, size) || besideOldStone(x, z, size) || besideItem(x, z, size)
  const standing = standingOnLand(trees)
  const index = new TreeIndex(standing)
  const boulders = placeCrags(index, isTaken, own(1))
  const besideStone = besideBoulders(boulders)
  const isStony: Occupies = (x, z, size) => isTaken(x, z, size) || besideStone(x, z, size)
  const wood = layTimber(index, isStony, own(2))
  const besideWood = roomFor(wood)
  const isFull: Occupies = (x, z, size) => isStony(x, z, size) || besideWood(x, z, size)
  const all = numbered(trees, standing, plantLand(standing, isFull, own(3)))
  return { trees: all, boulders, wood, items: strewLand(new TreeIndex(all), isFull, own(4)).map((thing, n) => ({ ...thing, id: items.length + n })) }
}
