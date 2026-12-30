import { beforeAll, describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { IDLE, Player } from '../src/player/player'
import { createLayout, type FallenWood } from '../src/world/layout'
import { streamDistance, WORLD } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { trunkPieces } from '../src/world/treeShapes'
import { Ground } from '../src/world/ground'
import { addEditableGround } from './streamScene'

beforeAll(loadRapier)

const layout = createLayout()
/** Height of the top of a trunk above the ground at one of its ends. */
const topAt = ({ x, y, z, r }: FallenWood['nodes'][number]) => y + r - terrainHeight(x, z)
/** Solid trunks that reach from one bank to the other, inside the walk, and that a player can get on. Not the rails of the footbridge. */
const bridges = layout.wood.filter(({ solid, nodes }) => {
  const [a, b] = [nodes[0]!, nodes.at(-1)!]
  const [da, db] = [streamDistance(a.x, a.z), streamDistance(b.x, b.z)]
  return solid && a.r > 0.06 && Math.max(topAt(a), topAt(b)) < 1.4 && da * db < 0 && Math.min(Math.abs(da), Math.abs(db)) > 1.4 && Math.min(a.x, b.x) > WORLD.playMinX + 2 && Math.max(a.x, b.x) < WORLD.playMaxX - 2
})

const cross = (nodes: FallenWood['nodes']) => {
  const [first, last] = [nodes[0]!, nodes.at(-1)!]
  const middle = (first.x + last.x) / 2
  const ground = new Ground({ minX: middle - 10, maxX: middle + 10 })
  const world = new PhysicsWorld()
  addEditableGround(world, ground)
  for (const wood of layout.wood) if (wood.solid && Math.abs(wood.nodes[0]!.x - middle) < 9) {
    wood.nodes.slice(1).forEach((b, i) => world.addCapsule(wood.nodes[i]!, b, (wood.nodes[i]!.r + b.r) / 2, { type: 'wood' }))
  }
  for (const tree of layout.trees) if (Math.abs(tree.x - middle) < 9) {
    for (const { a, b, radius } of trunkPieces(tree)) world.addCapsule(a, b, radius, { type: 'tree', id: tree.id })
  }
  world.step()
  const [dx, dz] = [last.x - first.x, last.z - first.z]
  const length = Math.hypot(dx, dz)
  const player = new Player(world, first.x - (dx / length) * 0.7, first.z - (dz / length) * 0.7, (x, z) => ground.heightAt(x, z))
  let onWood = 0
  // Look at the far end and press forward; jump when it does not go on, as a player would.
  for (let t = 0, stuck = 0; t < 14; t += STEP) {
    const { feet } = player
    if (levelDistance(last, feet) < 0.5) break
    const yaw = Math.atan2(-(last.x - feet.x), -(last.z - feet.z))
    player.step({ ...IDLE, forward: 1, yaw, jump: stuck > 0.4 }, STEP)
    world.step()
    stuck = player.speed < 0.3 && !player.isClimbing ? stuck + STEP : 0
    const share = ((feet.x - first.x) * dx + (feet.z - first.z) * dz) / length ** 2
    if (share > 0.2 && share < 0.8 && player.standsOnWood) onWood += STEP
  }
  return { rest: levelDistance(last, player.feet), onWood }
}

describe('trunks across the stream', () => {
  it('there are several', () => { expect(bridges.length).toBeGreaterThanOrEqual(4) })

  it.each(bridges.map(({ nodes }) => [Math.round(nodes[0]!.x), nodes] as const))('the one at x=%s can be crossed on top, both ways', (_, nodes) => {
    for (const way of [nodes, [...nodes].reverse()]) {
      const { rest, onWood } = cross(way)
      expect(rest).toBeLessThan(0.8)
      expect(onWood).toBeGreaterThan(1)
    }
  })
})
