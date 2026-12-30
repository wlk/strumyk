import { createRandom } from '../core/random'
import type { Species, TreeSkeleton } from '../world/treeSkeleton'
import type { Tube } from './tubes'

/** The finest twigs: thickness of the end compared with the beginning, and how freely both move. */
const TWIG_TIP = 0.4
const TWIG_FLEX = [0.9, 1] as const

/** The tubes of a tree: corners around by level, every n-th node, up to which level, and corners of the roots. */
export interface Detail { readonly sides: readonly number[]; readonly skip: readonly number[]; readonly levels?: number; readonly roots?: number }

export const tubesOf = ({ branches, roots }: TreeSkeleton, { radius, flare }: Species, { sides, skip, levels = 9, roots: rootSides }: Detail): readonly Tube[] => [
  ...branches.filter((b) => b.level <= levels).map((b, n): Tube => ({
    // Trunks come first, in the order of the stems.
    nodes: b.nodes, sides: Math.max(2, Math.round(sides[b.level]! * (b.level === 0 && radius < 0.07 ? 0.4 : 1))),
    skip: skip[b.level]!, phase: b.phase, flex: b.flex, ...(b.level === 0 ? { flare: { much: flare, ridges: roots.filter(({ stem }) => stem === n) } } : {}),
  })),
  ...(rootSides ? roots.map(({ nodes, angle }): Tube => ({ nodes, sides: rootSides, phase: angle })) : []),
]

/** The finest twigs as ribbons: thinner than a pixel from a few steps on. */
export const ribbonsOf = ({ twigs }: TreeSkeleton, every: number): readonly Tube[] =>
  twigs.filter((_, n) => n % every === 0).map(({ from, to, r, phase }) => ({ nodes: [{ ...from, r }, { ...to, r: r * TWIG_TIP, gives: 1 }], sides: 2, phase, flex: TWIG_FLEX }))

/** Berries hang from the last twigs: how many of those have one, and its half size, metres. */
const BERRIES = { share: 0.2, r: 0.0052 } as const
/** Berries as small pieces of ribbon, which always show their full width. */
export const berriesOf = ({ twigs }: TreeSkeleton, every: number): readonly Tube[] => {
  const random = createRandom(twigs.length)
  return twigs.filter(() => random() < BERRIES.share / every).map(({ to, phase }) => {
    const r = BERRIES.r * (0.8 + random() * 0.4)
    const at = (down: number, width: number) => ({ x: to.x, y: to.y - down * r, z: to.z, r: r * width, gives: 1 })
    return { nodes: [at(0, 0.55), at(1, 1), at(2, 0.55)], sides: 2, phase, flex: [TWIG_FLEX[1], TWIG_FLEX[1]], isFruit: true }
  })
}
