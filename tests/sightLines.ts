import { collect } from '../src/core/cells'
import { placedBy, vec3, type Vec3 } from '../src/core/math'
import { MOUNTAIN } from '../src/world/land/mountain'
import type { TreePlacement } from '../src/world/layout'
import { placeIn, TOWER } from '../src/world/site'
import { terrainHeight } from '../src/world/terrain'
import { TREE_SHAPES, treeRotation } from '../src/world/treeShapes'

/** Something round that hides what is behind it: a piece of a trunk or a branch, or the leaves at the end of a twig. */
interface Ball { readonly x: number; readonly y: number; readonly z: number; readonly r: number }
/** Branches thinner than this hide nothing, and so far apart are the pieces of the others, metres. */
const WOOD = { least: 0.03, every: 0.3 } as const
/** How far around the end of a twig its leaves hide something, metres. */
const LEAVES = 0.24
/** They are looked up by squares of this size, metres. */
const CELL = 2
/** A line of sight is looked at every so many metres: not at the eye, and not at what it is about. */
const LINE = { every: 0.4, from: 1, spares: 0.7 } as const

const keyOf = (x: number, z: number): number => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)

const ballsOf = (tree: TreePlacement, isBare: boolean): readonly Ball[] => {
  const place = placedBy(vec3(tree.x, tree.y, tree.z), treeRotation(tree), tree.scale)
  const { branches, tips } = TREE_SHAPES[tree.species]![tree.shape]!
  const wood = branches.flatMap(({ nodes }) => nodes.slice(1).flatMap((next, n) => {
    const r = ((nodes[n]!.r + next.r) / 2) * tree.scale
    if (r < WOOD.least) return []
    const [a, b] = [place(nodes[n]!), place(next)]
    const parts = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / WOOD.every))
    return Array.from({ length: parts + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / parts, y: a.y + ((b.y - a.y) * k) / parts, z: a.z + ((b.z - a.z) * k) / parts, r: Math.max(r, LINE.every / 2) }))
  }))
  return isBare ? wood : [...wood, ...tips.map(({ position }) => ({ ...place(position), r: LEAVES * Math.min(1, tree.scale) }))]
}

/** Trees with their leaves, or without, as something that one looks through. Tells whether one place can be seen from another. */
export const thicket = (trees: readonly TreePlacement[], isBare = false): ((eye: Vec3, place: Vec3) => boolean) => {
  const cells = new Map<number, Ball[]>()
  for (const ball of trees.flatMap((tree) => ballsOf(tree, isBare))) collect(cells, keyOf(ball.x, ball.z), ball)
  return (eye, place) => {
    const far = Math.hypot(place.x - eye.x, place.y - eye.y, place.z - eye.z)
    for (let d = LINE.from; d < far - LINE.spares; d += LINE.every) {
      const [x, y, z] = [eye.x + ((place.x - eye.x) * d) / far, eye.y + ((place.y - eye.y) * d) / far, eye.z + ((place.z - eye.z) * d) / far]
      if (terrainHeight(x, z) > y + 0.05) return false
      if (cells.get(keyOf(x, z))?.some((ball) => Math.hypot(ball.x - x, ball.y - y, ball.z - z) < ball.r)) return false
    }
    return true
  }
}

/** Places on the side of the mountain that is turned to the stream, from its foot up to the edge of its top. */
export const mountainSlope = (): readonly Vec3[] => [8, 14, 20, 27].flatMap((away) => [-0.8, -0.4, 0, 0.4, 0.8].map((turn) => {
  const [x, z] = [MOUNTAIN.x + Math.sin(turn) * away, MOUNTAIN.z - Math.cos(turn) * away]
  return vec3(x, terrainHeight(x, z) + 0.3, z)
}))

/** Both halves of every wall of the tower that somebody would see from below, and its middle, as shares of half its width. */
const WALLS = [[-0.8, -1], [0, -1], [0.8, -1], [1, -0.8], [1, 0], [1, 0.8], [-1, -0.8], [-1, 0], [-1, 0.8]] as const
/** Places on the walls of the tower that are turned to somebody, at three heights. */
export const wallsFacing = (eye: Vec3): readonly Vec3[] => {
  const [ground, half] = [terrainHeight(TOWER.x, TOWER.z), TOWER.inner + TOWER.wall]
  return WALLS.flatMap(([a, b]) => {
    const [x, z] = placeIn(TOWER, a * half, b * half)
    const [outX, outZ] = placeIn({ x: 0, z: 0, yaw: TOWER.yaw }, Math.abs(a) === 1 ? a : 0, Math.abs(b) === 1 ? b : 0)
    return (eye.x - x) * outX + (eye.z - z) * outZ > 1 ? [1.5, 4, 6.5].map((up) => vec3(x, ground + up, z)) : []
  })
}
