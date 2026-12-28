import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player } from '../src/player/player'
import { createLayout } from '../src/world/layout'
import { terrainHeight } from '../src/world/terrain'
import { hollowDepth, UPROOTED, type Uprooted } from '../src/world/uprooted'

const { wood } = createLayout()
const REACH = 8
const trees: readonly (readonly [string, Uprooted])[] = Object.entries(UPROOTED)

beforeAll(loadRapier)

/**
 * Somebody beside a torn-out tree, `back` metres behind its foot, where it stood, and the ground and all solid wood around. Null
 * where nobody gets to, because the forest that one can walk in ends there.
 */
const beside = ({ foot: [x, z], crown }: Uprooted, back: number, across: number) => {
  const long = Math.hypot(crown[0] - x, crown[1] - z)
  const along = [(crown[0] - x) / long, (crown[1] - z) / long] as const
  const world = new PhysicsWorld()
  world.addGround(terrainHeight, { minX: x - REACH, maxX: x + REACH, minZ: z - REACH, maxZ: z + REACH }, 0.1)
  for (const { nodes } of wood.filter(({ solid, nodes: [first] }) => solid && Math.hypot(first!.x - x, first!.z - z) < REACH)) for (let n = 1; n < nodes.length; n++) {
    world.addCapsule(nodes[n - 1]!, nodes[n]!, (nodes[n - 1]!.r + nodes[n]!.r) / 2, { type: 'wood' })
  }
  world.step()
  const [startX, startZ] = [x - along[0] * back - along[1] * across, z - along[1] * back + along[0] * across]
  const player = new Player(world, startX, startZ, terrainHeight)
  player.step(IDLE, STEP)
  world.step()
  let highest = -Infinity
  if (Math.hypot(player.feet.x - startX, player.feet.z - startZ) > 0.15) return null
  return {
    player,
    /** How far they are behind the foot of the tree, less than 0 on the side of the trunk, and how far beside it. */
    back: (): number => (x - player.feet.x) * along[0] + (z - player.feet.z) * along[1],
    aside: (): number => Math.abs((x - player.feet.x) * along[1] - (z - player.feet.z) * along[0]),
    /** The feet, above the ground at the foot of the tree. */
    highest: (): number => highest,
    /** To the trunk, or away from it, turned to one side by so much, radians. */
    walk: (seconds: number, toward: 1 | -1, { crouch = false, turned = 0 } = {}): void => {
      const yaw = Math.atan2(-along[0] * toward, -along[1] * toward) + turned
      for (let t = 0; t < seconds; t += STEP) {
        player.step({ ...IDLE, yaw, forward: 1, crouch }, STEP)
        world.step()
        highest = Math.max(highest, player.feet.y - terrainHeight(x, z))
      }
    },
  }
}

describe('somebody who walks around a torn-out tree', () => {
  it.each(trees.filter(([, { radius }]) => radius > 1))('cannot walk through its wall of earth, not even crouching below the trunk: %s', (_, tree) => {
    const tried = [-0.6, -0.3, 0, 0.3, 0.6].flatMap((across) => [false, true].flatMap((crouch) => ([1, -1] as const).map((side) => {
      const scene = beside(tree, 1.7 * side, across * tree.radius)
      if (!scene) return false
      for (let part = 0; part < 25 && scene.back() * side > -0.2; part++) scene.walk(0.1, side, { crouch })
      // Whoever got to the other side slid along the wall and went around it, or climbed over it from the trunk.
      const past = scene.back() * side <= -0.2 && scene.highest() < tree.radius
      if (past) expect(scene.aside(), `${across} of the radius from its middle, from side ${side}`).toBeGreaterThan(tree.radius * 0.85)
      return true
    })))
    expect(tried.filter(Boolean).length).toBeGreaterThan(6)
  })

  // Behind the second giant nobody gets.
  it.each(trees.filter(([name]) => name !== 'secondGiant'))('gets out of the hollow by walking, also up the hill behind it: %s', (_, tree) => {
    for (const turned of [-0.8, 0.8]) {
      const scene = beside(tree, tree.radius * 0.8, 0)!
      expect(hollowDepth(scene.player.feet.x, scene.player.feet.z)).toBeGreaterThan(tree.deep * 0.4)
      scene.walk(3, -1, { turned })
      expect(hollowDepth(scene.player.feet.x, scene.player.feet.z)).toBe(0)
    }
  })
})
