import { smoothstep } from '../core/math'
import { noise2 } from '../core/noise'
import { placeIn, type Place, type Spot } from './site'
import { FRAMES } from './spots/places'
import { zAt } from './stream'

/**
 * A tree that a storm threw over with its roots. They stand upright at its foot, a wall of earth, and where they were is a hollow
 * now: the tree stood there. All metres.
 */
export interface Uprooted {
  /** The foot of the lying trunk, in the middle of the wall, and a place further along the trunk. */
  readonly foot: Spot
  readonly crown: Spot
  /** Half as wide as the wall is. */
  readonly radius: number
  readonly thickness: number
  /** How far the hollow goes down below the ground around it. */
  readonly deep: number
}

/** The trunks as the tables of dead wood give them: x, and the distance from the middle of the stream. */
export const OLD_GIANTS = [
  { from: [541, -9.4], to: [548.6, 7.2] },
  { from: [575, 10.8], to: [563.5, 3.2] },
] as const satisfies readonly { readonly from: Place; readonly to: Place }[]
/** The same for the places of the photos: location 8 and 3 in the axes of their places, 11 again beside the stream. */
export const PLACED_GIANT = { from: [-6.35, 1.7], to: [-4.5, 1.1] } as const
export const PLACED_STUB = { from: [5.5, -1.5], to: [6.9, -1.9] } as const
export const PLACED_SMALL = { from: [-106.4, 9.9], to: [-102.6, 10.7] } as const

const beside = ([x, distance]: Place): Spot => [x, zAt(x, distance)]
type Size = Pick<Uprooted, 'radius' | 'thickness' | 'deep'>
const besideStream = ({ from, to }: { readonly from: Place; readonly to: Place }, size: Size): Uprooted => ({ foot: beside(from), crown: beside(to), ...size })

export const UPROOTED = {
  // Not as deep as the wall is high: behind it a hill begins, which is steep enough to climb without a hollow.
  firstGiant: besideStream(OLD_GIANTS[0], { radius: 1.8, thickness: 0.75, deep: 0.44 }),
  secondGiant: besideStream(OLD_GIANTS[1], { radius: 1.65, thickness: 0.7, deep: 0.46 }),
  // It has a pit already, on which the height of its trunk depends. This one only brings it up to the wall.
  placedGiant: { foot: placeIn(FRAMES.giant, ...PLACED_GIANT.from), crown: placeIn(FRAMES.giant, ...PLACED_GIANT.to), radius: 1.6, thickness: 0.85, deep: 0.32 },
  placedStub: { foot: placeIn(FRAMES.clearing, ...PLACED_STUB.from), crown: placeIn(FRAMES.clearing, ...PLACED_STUB.to), radius: 0.72, thickness: 0.42, deep: 0.22 },
  placedSmall: besideStream(PLACED_SMALL, { radius: 0.55, thickness: 0.32, deep: 0.17 }),
} as const satisfies Readonly<Record<string, Uprooted>>

/**
 * The hollow, in shares of the radius: how far it reaches away from the trunk and to the sides, and from where on it gets shallow.
 * `wall`: there it begins below the wall, and there it is as deep as it gets. The trunk itself lies on ground that stayed.
 */
const HOLLOW = { long: 1.75, wide: 1.15, shallow: 0.05, wall: [0.04, 0.24] } as const
/** Its edge crumbled: it comes and goes by this share, over lumps of this size, metres. */
const CRUMBLED = { share: 0.14, size: 0.8 } as const
/** Earth fell from the roots on both sides of the wall: from here to there it gets less, in shares of the radius. Its edge is ragged, by a share too, over patches of `size` metres. */
const FALLEN_EARTH = { back: [0.26, 0.75], across: [0.75, 1.15], ragged: 0.25, size: 0.32 } as const

interface Sited extends Uprooted { readonly away: Spot; readonly reach: number }
const SITED: readonly Sited[] = Object.values(UPROOTED).map((tree: Uprooted) => {
  const [dx, dz] = [tree.foot[0] - tree.crown[0], tree.foot[1] - tree.crown[1]]
  const long = Math.hypot(dx, dz)
  return { ...tree, away: [dx / long, dz / long], reach: tree.radius * Math.hypot(HOLLOW.long, HOLLOW.wide) * (1 + CRUMBLED.share) }
})

/** The torn-out tree at a place, and where the place is seen from its foot: away from the trunk, and across. */
const find = (x: number, z: number): { readonly tree: Sited; readonly back: number; readonly across: number } | null => {
  for (const tree of SITED) {
    const [dx, dz] = [x - tree.foot[0], z - tree.foot[1]]
    if (Math.abs(dx) > tree.reach || Math.abs(dz) > tree.reach) continue
    return { tree, back: dx * tree.away[0] + dz * tree.away[1], across: dz * tree.away[0] - dx * tree.away[1] }
  }
  return null
}

/** How far the ground sank where a tree was torn out, metres. 0 everywhere else. */
export const hollowDepth = (x: number, z: number): number => {
  const found = find(x, z)
  if (!found || found.back <= 0) return 0
  const { tree: { radius, deep }, back, across } = found
  const crumbled = 1 + CRUMBLED.share * noise2(x / CRUMBLED.size + 5, z / CRUMBLED.size)
  const out = Math.hypot(back / (HOLLOW.long * radius), across / (HOLLOW.wide * radius)) * crumbled
  return deep * smoothstep(HOLLOW.wall[0] * radius, HOLLOW.wall[1] * radius, back) * (1 - smoothstep(HOLLOW.shallow, 1, out))
}

/** Whether a tree was torn out here: in its hollow, and around its wall of earth, which had another shape before there were hollows. */
export const isBesideUprooted = (x: number, z: number): boolean => hollowDepth(x, z) > 0 || fallenEarthAt(x, z) > 0

/** How much bare earth lies there, because it fell from torn roots: 1 at the foot of the wall, 0 away from it. */
export const fallenEarthAt = (x: number, z: number): number => {
  const found = find(x, z)
  if (!found) return 0
  const { tree: { radius }, back, across } = found
  const ragged = FALLEN_EARTH.ragged * noise2(x / FALLEN_EARTH.size, z / FALLEN_EARTH.size + 9)
  return (1 - smoothstep(...FALLEN_EARTH.back, Math.abs(back) / radius + ragged)) * (1 - smoothstep(...FALLEN_EARTH.across, Math.abs(across) / radius + ragged))
}
