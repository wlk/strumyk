import { add, clamp01, dot, length, lerp, lerp3, rotate, scale, sub, type Vec3 } from '../src/core/math'
import type { Item } from '../src/physics/physicsWorld'
import type { BonePose } from '../src/player/skeleton'

/** Distance of points from the bark of the main limb of a piece of wood that is drawn at `at`, metres. Below 0 they are inside. */
export const barkOf = ({ shape, scale: size }: Item, { position, rotation }: BonePose): ((point: Vec3) => number) => {
  if (shape.kind === 'rock') throw new Error('Not wood')
  const nodes = shape.limbs[0]!.map((node) => ({ r: node.r * size, at: add(position, rotate(rotation, scale(node, size))) }))
  return (point) => Math.min(...nodes.slice(1).map((b, i) => {
    const a = nodes[i]!
    const way = sub(b.at, a.at)
    const t = clamp01(dot(sub(point, a.at), way) / dot(way, way))
    return length(sub(point, lerp3(a.at, b.at, t))) - lerp(a.r, b.r, t)
  }))
}
