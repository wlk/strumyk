import { lerp, smoothstep } from '../core/math'
import { noise2 } from '../core/noise'
import { localOf, placeIn, type Frame, type Place } from './site'
import { createWay } from './spots/way'
import { zAt } from './stream'

/** A trunk that boars rub against. Metres: where it stands, seen from the middle of the wallow, how thick it is, and how high the mud on it goes. */
interface Rubbed { readonly at: Place; readonly radius: number; readonly upTo: number }

/**
 * A hollow where wild boar roll in the mud. Its axes are a: downstream, and b: toward +z. Metres: half of its length and width, the
 * trees beside it, and the ways that the animals have trodden, from the edge of the hollow outward.
 */
export interface Wallow {
  readonly frame: Frame
  readonly long: number
  readonly wide: number
  readonly trees: readonly Rubbed[]
  readonly ways: readonly (readonly Place[])[]
}

/**
 * Chosen by hand: the forest has this hollow by itself, between trees that boars would like, and no thing lies in it. Its ground stays as
 * it is, only the leaves are gone. The trees are those of the layout; `tests/wallow.test.ts` tells when one of them has moved.
 */
export const WALLOWS: readonly Wallow[] = [
  {
    // Beside the outlet of the pond, below the slope.
    frame: { x: 154.95, z: zAt(154.95, -6.6), yaw: 0 }, long: 1.65, wide: 1.05,
    trees: [{ at: [-1.03, 0.57], radius: 0.13, upTo: 0.68 }, { at: [3.34, -0.33], radius: 0.18, upTo: 0.74 }, { at: [-3.5, -1.39], radius: 0.25, upTo: 0.8 }],
    ways: [
      [[1.3, -0.1], [2.1, -0.3], [2.98, -0.25]],
      // Around the hazel.
      [[-1.4, -0.15], [-2.4, -0.2], [-3.1, -0.95]],
      // They come from the stream.
      [[0.2, 0.8], [0.7, 1.7], [0.8, 2.7]],
    ],
  },
]

/** Nothing of a wallow is further from its middle than this, metres. */
const REACH = 4.5
/**
 * The edge is ragged by this share of the way to it, and the mud gets shallow between these two. A way is narrower and less deep the
 * further it leads: half of its width in metres, and how muddy it is, at its beginning and at its end. Beside a trunk the animals stood
 * and turned: `stand` is how far the ground is trodden there. The trunk itself is on firm ground, with so much of it around, metres.
 */
const MUD = { ragged: 0.3, shallow: [0.72, 1.12], width: [0.42, 0.3], depth: [1, 0.86], stand: 0.55, firm: [0.05, 0.17] } as const

const toWays = new Map(WALLOWS.map((wallow) => [wallow, wallow.ways.map((way) => createWay(way.map((place) => {
  const [x, z] = placeIn(wallow.frame, ...place)
  return { x, z, y: 0 }
}), MUD.width[0] * 1.5))]))

/** Trees with mud on their bark, with their places in the world. */
export const rubbedTrees = ({ frame, trees }: Wallow): readonly (Omit<Rubbed, 'at'> & { readonly x: number; readonly z: number })[] =>
  trees.map(({ at, radius, upTo }) => {
    const [x, z] = placeIn(frame, ...at)
    return { x, z, radius, upTo }
  })

/** Muddy up to a third of the way out, and less and less from there. */
const fading = (share: number): number => 1 - smoothstep(0.35, 1, share)

/** How deep the mud of a wallow is: 1 in its middle, 0 everywhere else. */
export const wallowAt = (x: number, z: number): number => {
  const wallow = WALLOWS.find(({ frame }) => Math.abs(x - frame.x) < REACH && Math.abs(z - frame.z) < REACH)
  if (!wallow) return 0
  const [a, b] = localOf(wallow.frame, x, z)
  const ragged = MUD.ragged * (noise2(x * 1.7 + 5, z * 1.7) * 0.6 + noise2(x * 4.6, z * 4.6 + 21) * 0.4)
  const hollow = 1 - smoothstep(...MUD.shallow, Math.hypot(a / wallow.long, b / wallow.wide) + ragged)
  const ways = toWays.get(wallow)!.map((toWay) => {
    const nearest = toWay(x, z)
    return nearest ? lerp(...MUD.depth, nearest.along) * fading(nearest.distance / lerp(...MUD.width, nearest.along) + ragged) : 0
  })
  const beside = wallow.trees.map(({ at, radius }) => Math.hypot(a - at[0], b - at[1]) - radius)
  const stands = beside.map((away) => fading(away / MUD.stand + ragged) * fading(Math.hypot(a, b) / REACH))
  return Math.max(hollow, ...ways, ...stands) * Math.min(...beside.map((away) => smoothstep(...MUD.firm, away)))
}
