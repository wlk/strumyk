import { PhysicsWorld, STEP, TILE } from '../src/physics/physicsWorld'
import { applyWater } from '../src/physics/buoyancy'
import { StreamWater } from '../src/sim/streamWater'
import { Ground } from '../src/world/ground'
import { halfWidth, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'

export const INFLOW = 0.02
export const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

/** All of the ground at once; the game adds it tile by tile. */
export const addEditableGround = (world: PhysicsWorld, ground: Ground): void => {
  for (let n = 0; n < Math.ceil((ground.nx - 1) / TILE); n++) world.addGroundTile(ground, n)
  world.followGround(ground)
}

/** A stretch of the real stream with physics and water running together. */
export const streamScene = (minX: number, maxX: number, settleSeconds = 15) => {
  const world = new PhysicsWorld()
  const ground = new Ground({ minX, maxX })
  addEditableGround(world, ground)
  const water = new StreamWater(ground)
  water.open(0, water.sim.nx, INFLOW)
  water.settle(INFLOW, settleSeconds)
  const run = (seconds: number, inflow = INFLOW) => {
    for (let t = 0; t < seconds; t += STEP) {
      applyWater(world.items.values(), water.sim, STEP)
      world.step()
      water.update(world.items.values(), STEP, inflow)
    }
  }
  return { world, water, ground, run }
}

/** Two layers of rocks across the channel, as a player would pile them. */
export const pileRocks = (world: PhysicsWorld, x: number): readonly number[] => {
  const width = halfWidth(x) + 0.35
  let id = 100
  for (const [layer, spacing] of [[0, 0.2], [1, 0.22]] as const) {
    for (let d = -width; d <= width; d += spacing) {
      const z = zAt(x, d)
      const at = { x: x + (layer ? 0.06 : 0), y: terrainHeight(x, z) + 0.12 + layer * 0.24, z }
      world.addItem({ id: id++, kind: 'rock', variant: id % 6, scale: 1.15 }, at, LEVEL)
    }
  }
  return Array.from({ length: id - 100 }, (_, n) => n + 100)
}
