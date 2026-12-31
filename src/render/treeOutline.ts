import type { TreeSkeleton } from '../world/treeSkeleton'
import type { Storey } from './edges'

/** A tree is measured in storeys of about this height, metres. The lower they are, the closer one can tell whether the picture shows it, and the longer that takes. */
const STOREY = 3
/** The largest leaves reach so far beyond the tip of their twig, metres. The fewer a tree has, the larger they are: see `treeDetail.ts`. */
const LEAVES = { reach: 0.65, allUntil: 12, grows: 0.45 } as const
/** In the wind, and shaken by somebody, a tree sways by no more than this, metres. */
const SWAYS = 0.8

type Place = Readonly<Record<'x' | 'y' | 'z', number>>

/** How far the wood of a tree reaches from its middle, storey by storey: a trunk is thin, and its crown is wide. */
export const outlineOf = ({ branches, twigs, roots }: TreeSkeleton): readonly Storey[] => {
  const lines: readonly (readonly Place[])[] = [...branches.map(({ nodes }) => nodes), ...roots.map(({ nodes }) => nodes), ...twigs.map(({ from, to }) => [from, to])]
  const lowest = lines.reduce((least, line) => line.reduce((low, { y }) => Math.min(low, y), least), 0)
  const highest = lines.reduce((most, line) => line.reduce((high, { y }) => Math.max(high, y), most), 0)
  const count = Math.max(1, Math.round((highest - lowest) / STOREY))
  const height = (highest - lowest) / count
  const storeyOf = ({ y }: Place): number => Math.min(count - 1, Math.floor((y - lowest) / height))
  const widest = new Float32Array(count)
  for (const line of lines) line.forEach((place, n) => {
    const reach = Math.hypot(place.x, place.z)
    // A piece of wood may go through several of them.
    const [from, to] = [storeyOf(line[Math.max(0, n - 1)]!), storeyOf(place)]
    for (let storey = Math.min(from, to); storey <= Math.max(from, to); storey++) widest[storey] = Math.max(widest[storey]!, reach, n > 0 ? Math.hypot(line[n - 1]!.x, line[n - 1]!.z) : 0)
  })
  return Array.from(widest, (radius, n): Storey => [lowest + n * height, lowest + (n + 1) * height, radius])
}

/** How much wider than its wood a tree is at this distance, metres. */
export const leafRoom = (distance: number): number => SWAYS + LEAVES.reach * Math.max(1, distance / LEAVES.allUntil) ** LEAVES.grows
