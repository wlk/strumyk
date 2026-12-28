import type { Random } from '../../core/random'
import { PLACED_GIANT, UPROOTED } from '../uprooted'
import { colony, single } from './brackets'
import { FRAMES } from './places'
import { rootPlate } from './rootPlate'
import type { Scene } from './scene'
import { cutOf, lying, stump } from './timber'

const G = FRAMES.giant

/** Location 8: an old beech that fell with its roots. The trunk broke behind the foot, and somebody sawed off the crown. */
export const makeGiant = (random: Random): Scene => {
  const foot = lying(G, { ...PLACED_GIANT, r: [0.5, 0.42], lift: [0.36, 0.04], parts: 4, broken: [false, true], moss: 0.85, skin: 'smooth', rough: 0.1 })
  const trunk = lying(G, { from: [-3.15, 0.7], to: [3.4, -1.3], r: [0.46, 0.39], lift: [-0.05, 0], bow: 0.12, broken: [true, true], moss: 0.35, skin: 'flaked', rough: 0.05 })
  // Two stems side by side, cut to different lengths.
  const stems = [
    lying(G, { from: [1.9, -0.75], to: [7, -1.7], r: [0.37, 0.22], bow: 0.16, broken: [true, false], moss: 0.4, skin: 'flaked', rough: 0.05 }),
    lying(G, { from: [1.9, -0.95], to: [6.1, -3.2], r: [0.35, 0.19], lift: [-0.02, 0.08], bow: -0.2, broken: [true, false], moss: 0.25, skin: 'flaked', rough: 0.05 }),
  ]
  const stumps = [stump(G, [1.6, 3.4], 0.2, 0.36, { moss: 0.8 }), stump(G, [-1.8, -3.1], 0.15, 0.3, { moss: 0.5 }), stump(G, [7.4, 1.1], 0.24, 0.44, { moss: 0.7 })]
  // Firewood that nobody fetched.
  const stack = [[0, 0], [0.32, 0], [0.64, 0], [0.16, 0.26], [0.48, 0.26]].map(([aside, up]) =>
    lying(G, { from: [5.2, 3 + aside!], to: [6.5, 3 + aside!], r: [0.15, 0.14], lift: [up!, up!], parts: 3, moss: 0.5 }))
  const plate = rootPlate(foot.nodes[0]!, foot.nodes[1]!, { tree: UPROOTED.placedGiant, ring: 1.12, earth: 'clay', lumps: 9, arms: 26, threads: 90 }, random)
  return {
    wood: [foot, trunk, ...stems, ...plate, ...stumps, ...stack],
    cuts: [...stems.map((stem) => cutOf(stem, 'last', 0.75)), cutOf(stumps[0]!, 'last', 0.9), cutOf(stumps[2]!, 'last', 0.8), ...stack.flatMap((log) => [cutOf(log, 'first', 0.55), cutOf(log, 'last', 0.55)])],
    brackets: [
      ...colony(trunk, { from: 0.08, to: 0.95, clusters: 12, each: [4, 9], size: [0.05, 0.19], rise: [-0.2, 0.55] }, random),
      ...stems.flatMap((stem) => colony(stem, { from: 0.4, to: 0.9, clusters: 3, each: [3, 5], size: [0.04, 0.14], rise: [-0.1, 0.5] }, random)),
      single(trunk, { along: 0.62, rise: 0.15, side: 1 }, 0.3, 'shelf'), single(trunk, { along: 0.36, rise: 0.3, side: -1 }, 0.26, 'shelf'),
    ],
  }
}
