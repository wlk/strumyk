import { add, lerp, vec3 } from '../../core/math'
import type { Random } from '../../core/random'
import type { FallenWood } from '../layout'
import type { BranchNode } from '../treeSkeleton'
import { colony } from './brackets'
import { FRAMES } from './places'
import type { Scene } from './scene'
import { brush, cutOf, lying, onGround, stump, wood } from './timber'

const { hollow: H, bowl: B } = FRAMES

/** Location 6: black stumps and short logs between the mounds, dry branches on the crest. */
export const makeHollow = (random: Random): Scene => {
  const stumps = [stump(H, [2.6, 1.6], 0.16, 0.42, { moss: 0.2 }), stump(H, [-3.2, 2.2], 0.2, 0.3, { moss: 0.5 }), stump(H, [4.9, -2.7], 0.13, 0.62, { moss: 0.1 }, [0.15, 0])]
  const logs = [
    lying(H, { from: [-1.6, 2.7], to: [0.7, 3.2], r: [0.15, 0.13], moss: 0.5 }), lying(H, { from: [3.6, 2.6], to: [4.7, 1.7], r: [0.12, 0.11], parts: 5, moss: 0.3 }),
    lying(H, { from: [-5.2, -1.6], to: [-3.9, -2.5], r: [0.1, 0.09], parts: 5, moss: 0.4 }),
  ]
  return {
    wood: [...stumps, ...logs, ...brush(H, [-6.7, 0.1], 22, 1, random)], cuts: [cutOf(stumps[1]!, 'last', 0.9), cutOf(logs[1]!, 'first', 0.7), cutOf(logs[1]!, 'last', 0.7)],
    brackets: colony(stumps[0]!, { from: 0.5, to: 0.95, clusters: 2, each: [2, 4], size: [0.04, 0.09], rise: [-0.1, 0.1] }, random),
  }
}

/** The tree it broke from, the highest point and the place where it touches the ground again. */
const BOUGH = { root: [-3.4, 2.1], top: [-0.7, 1.5], tip: [2.6, 0.5], from: 2.3, height: 3.1, r: [0.13, 0.045] } as const
export const BOUGH_TREE = BOUGH.root

/** Location 7: a dead bough without bark bends down from its tree like an arch. */
const makeBough = (): readonly FallenWood[] => {
  const [root, top, tip] = [onGround(B, BOUGH.root, BOUGH.from), onGround(B, BOUGH.top, BOUGH.height), onGround(B, BOUGH.tip, 0.02)]
  // The middle point of the curve lies so high that the curve itself reaches `top`.
  const pull = add(vec3(top.x * 2, top.y * 2, top.z * 2), vec3(-(root.x + tip.x) / 2, -(root.y + tip.y) / 2, -(root.z + tip.z) / 2))
  const at = (t: number): BranchNode => {
    const [p, q, s] = [(1 - t) ** 2, 2 * t * (1 - t), t * t]
    return { x: root.x * p + pull.x * q + tip.x * s, y: root.y * p + pull.y * q + tip.y * s, z: root.z * p + pull.z * q + tip.z * s, r: lerp(BOUGH.r[0], BOUGH.r[1], t) }
  }
  const main = Array.from({ length: 15 }, (_, i) => at(i / 14))
  const twig = (t: number, reach: number, drop: number): FallenWood => {
    const from = at(t)
    return wood(Array.from({ length: 6 }, (_, i): BranchNode => {
      const s = i / 5
      return { x: from.x + reach * s, y: from.y - drop * s * s + 0.15 * s, z: from.z + reach * 0.6 * s + 0.05 * Math.sin(s * 6), r: from.r * lerp(0.5, 0.12, s) }
    }), { moss: 0, skin: 'bare', solid: false })
  }
  return [wood(main, { moss: 0.05, skin: 'bare' }), twig(0.45, 1.1, 0.9), twig(0.6, -0.8, 0.7), twig(0.74, 0.9, 0.5)]
}

export const makeBowl = (random: Random): Scene => {
  const stumps = [stump(B, [4.6, -2.4], 0.17, 0.34, { moss: 0.6 }), stump(B, [-6.4, 1.7], 0.21, 0.42, { moss: 0.8 }), stump(B, [7.6, 2.6], 0.14, 0.5, { moss: 0.3 }, [0, 0.12]), stump(B, [1.9, 3.8], 0.19, 0.3, { moss: 0.9 })]
  return {
    wood: [...makeBough(), ...stumps, lying(B, { from: [-8.4, -2], to: [-5, -3], r: [0.14, 0.1], moss: 0.7 }), ...brush(B, [8.8, 0.4], 10, 0.8, random)],
    cuts: [cutOf(stumps[0]!, 'last', 0.8), cutOf(stumps[3]!, 'last', 1)], brackets: [],
  }
}
