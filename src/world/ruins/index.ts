import { clamp01 } from '../../core/math'
import { createRandom } from '../../core/random'
import type { FallenWood, TreePlacement } from '../layout'
import { distanceToWalls, localOf, onTrail, placeIn, TOWER, type Place } from '../site'
import { SITE_LEVEL, terrainHeight } from '../terrain'
import { SPECIES, speciesIndex } from '../treeSkeleton'
import type { Board, Solid, Stone } from './blocks'
import { growAround, type Growth } from './growth'
import { FALLEN_TREE, makeTower } from './tower'

export type { Board, Solid, Stone, StoneKind } from './blocks'
export type { Growth, Plant } from './growth'
export type { IvyLeaf } from './ivy'
export { FALLEN_TREE } from './tower'
export { shelterHeight } from './shelter'

/** The tower: what stops the player, and what is only seen. */
export interface Ruins { readonly solids: readonly Solid[]; readonly stones: readonly Stone[]; readonly boards: readonly Board[]; readonly growth: Growth }

/** `wood` are the beams: they belong to the other fallen wood. */
export const createRuins = (seed = 41): { readonly ruins: Ruins; readonly wood: readonly FallenWood[] } => {
  const random = createRandom(seed)
  const { solids, stones, boards, growth, wood } = makeTower(random)
  return { ruins: { solids, stones, boards, growth: { ...growth, plants: [...growth.plants, ...growAround(random)] } }, wood }
}

/** Bushes around the tower, in its own axes: beside the door, the trail and the fallen tree there is room to walk. */
const BUSHES: readonly (readonly [a: number, b: number, scale: number])[] = [
  [3.9, 1.3, 0.8], [4, 2.7, 1.05], [2.6, 4.1, 0.95], [0.3, 4, 0.8], [-1.9, 4.2, 1.05], [-4.1, 3.7, 0.9], [-3.9, -3.7, 0.7],
]

const ON_WALL = TOWER.inner + TOWER.wall / 2
/** Two took root on the broken walls, and one below the hole in the first floor, through which it reaches for the light. */
const SAPLINGS = [
  { a: -1.5, b: ON_WALL, y: 3.2, scale: 0.72, leanX: -0.1, leanZ: 0.12 }, { a: -ON_WALL, b: -1.7, y: 4.1, scale: 0.6, leanX: -0.16, leanZ: 0.03 }, { a: -0.8, b: -0.12, y: -0.03, scale: 1.05, leanX: 0.02, leanZ: -0.02 },
] as const

/** What grows here on purpose. The numbers of the trees go on from `firstId`. */
export const plantRuins = (firstId: number): readonly TreePlacement[] => {
  const bushes = BUSHES.map(([a, b, scale], n) => {
    const [x, z] = placeIn(TOWER, a, b)
    return { species: speciesIndex('bush'), x, z, y: terrainHeight(x, z) - 0.03, scale, yaw: n * 2.4, leanX: 0, leanZ: 0 }
  })
  const saplings = SAPLINGS.map(({ a, b, y, scale, leanX, leanZ }, n) => {
    const [x, z] = placeIn(TOWER, a, b)
    return { species: speciesIndex('sapling'), x, z, y: SITE_LEVEL + y, scale, yaw: 1 + n * 1.9, leanX, leanZ }
  })
  return [...bushes, ...saplings].map((plant, n) => ({ ...plant, id: firstId + n, shape: n % 2 }))
}

/** Room that trees leave around the walls; crowns need more of it. */
const ROOM = { big: 1.5, small: 0.5, fallen: 0.55, view: 2.2 } as const
/** What nothing may hide: a crown there would do so for half of the year. */
const VIEWS: readonly { readonly from: Place; readonly to: Place }[] = [
  // From the top, the first metres of the way to the pond.
  { from: [2, -1.6], to: [12, -3.1] },
  // From the stream, the wall with the door and the window: for somebody who comes down along it, and for somebody who stands before it.
  { from: [-1, -3.5], to: [-7, -8] }, { from: [-1, -3.5], to: [1.5, -10] },
]
/** Distance from a straight line between two places of the tower, metres. */
const fromLine = (root: Place, tip: Place, x: number, z: number): number => {
  const [a, b] = localOf(TOWER, x, z)
  const [da, db] = [tip[0] - root[0], tip[1] - root[1]]
  const t = clamp01(((a - root[0]) * da + (b - root[1]) * db) / (da * da + db * db))
  return Math.hypot(a - root[0] - da * t, b - root[1] - db * t)
}
const TRAIL_ROOM = 0.1
/** The trunk of the fallen tree is no thicker than this, metres from its middle. */
const ON_TRUNK = 0.3

/** Whether a place lies on the fallen tree, seen from above. Whoever balances there is not in the tower. */
export const isOnFallenTree = (x: number, z: number): boolean => fromLine(FALLEN_TREE.root, FALLEN_TREE.tip, x, z) < ON_TRUNK

/** Whether a tree of the forest can stay where it is. */
export const isClearOfRuins = ({ x, z, species, scale }: Pick<TreePlacement, 'x' | 'z' | 'species' | 'scale'>): boolean => {
  const { height, radius, footprint } = SPECIES[species]!
  const room = (height > 8 ? ROOM.big : ROOM.small) + (radius + footprint) * scale
  return distanceToWalls(x, z) > room && onTrail(x, z) <= TRAIL_ROOM
    && fromLine(FALLEN_TREE.root, FALLEN_TREE.tip, x, z) > ROOM.fallen + (radius + footprint) * scale && VIEWS.every(({ from, to }) => fromLine(from, to, x, z) > ROOM.view)
}
