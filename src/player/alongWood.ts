import { clamp, dot, lerp, lerp3, normalize, scale, sub, type Vec3 } from '../core/math'
import type { WoodShape } from '../world/itemShapes'

/** A place on a piece of wood, seen from the wood: its middle line, the direction toward +x, and half its thickness there. */
export interface WoodPlace { readonly middle: Vec3; readonly axis: Vec3; readonly radius: number }

/** Half the width of a closed hand, and how far it stands out around the wood, metres. */
const HAND = { half: 0.06, thick: 0.035 } as const
/** Hands look for room on both sides of the place where they would like to be, metres: less far only to avoid a kink. */
const SEARCH = { step: 0.01, far: 0.4, near: 0.14 } as const
/** Wood that is less crooked than this, as the cosine of an angle, does not disturb the fingers. */
const STRAIGHT = 0.994
type Stretch = readonly [from: number, to: number]

/** The main limb at a distance along x from the middle of the wood, metres. */
export const placeOn = ({ limbs }: WoodShape, size: number, x: number): WoodPlace => {
  const nodes = limbs[0]!
  const next = clamp(nodes.findIndex((node) => node.x * size > x), 1, nodes.length - 1)
  const end = x >= nodes.at(-1)!.x * size ? nodes.length - 1 : next
  const [a, b] = [nodes[end - 1]!, nodes[end]!]
  const t = clamp((x / size - a.x) / (b.x - a.x), 0, 1)
  return { middle: scale(lerp3(a, b, t), size), axis: normalize(sub(b, a)), radius: lerp(a.r, b.r, t) * size }
}

/** Where the middle of a hand cannot be, along x: a twig grows out there, and stays close to the wood for a bit. */
const twigsOn = (shape: WoodShape, size: number): readonly Stretch[] =>
  shape.limbs.slice(1).map((limb) => {
    const [root, tip] = [limb[0]!, limb.at(-1)!]
    const around = placeOn(shape, size, root.x * size).radius + HAND.thick
    const aside = Math.hypot(tip.y - root.y, tip.z - root.z) * size
    const leaves = lerp(root.x, tip.x, Math.min(1, around / Math.max(aside, 1e-6))) * size
    return [Math.min(root.x * size, leaves) - HAND.half, Math.max(root.x * size, leaves) + HAND.half]
  })

/** Where fingers would lie on both sides of a kink. */
const kinksOn = ({ limbs }: WoodShape, size: number): readonly Stretch[] => {
  const nodes = limbs[0]!
  return nodes.slice(1, -1).flatMap((node, i): Stretch[] => {
    const isStraight = dot(normalize(sub(node, nodes[i]!)), normalize(sub(nodes[i + 2]!, node))) > STRAIGHT
    return isStraight ? [] : [[node.x * size - HAND.half, node.x * size + HAND.half]]
  })
}

/**
 * The closest place to the wished one where all hands close around bare wood, and around a straight piece of it if there is
 * one. `hands`: where they are, seen from that place.
 */
export const roomOn = (shape: WoodShape, size: number, wished: number, hands: readonly number[]): number => {
  const [nodes, twigs] = [shape.limbs[0]!, twigsOn(shape, size)]
  const [least, most] = [nodes[0]!.x * size + HAND.half - Math.min(...hands), nodes.at(-1)!.x * size - HAND.half - Math.max(...hands)]
  // Too short for them.
  if (least > most) return (least + most) / 2
  const from = clamp(wished, least, most)
  const closest = (taken: readonly Stretch[], furthest: number): number | undefined => {
    const isFree = (x: number): boolean => x >= least && x <= most && hands.every((hand) => taken.every(([a, b]) => x + hand <= a || x + hand >= b))
    for (let off = 0; off <= furthest; off += SEARCH.step) {
      const free = [from - off, from + off].find(isFree)
      if (free !== undefined) return free
    }
    return undefined
  }
  return closest([...twigs, ...kinksOn(shape, size)], SEARCH.near) ?? closest(twigs, SEARCH.far) ?? from
}
