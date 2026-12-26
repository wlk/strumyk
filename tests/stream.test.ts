import { beforeAll, describe, expect, it } from 'vitest'
import { loadRapier } from '../src/physics/physicsWorld'
import { centerZ, halfWidth, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { LEVEL, streamScene } from './streamScene'

beforeAll(loadRapier)

describe('undisturbed stream', () => {
  it.each([['ravine', 4, 34, [10, 20, 28]], ['floodplain', 52, 86, [58, 68, 78]]] as const)('flows through the %s and stays in its bed', (_, minX, maxX, spots) => {
    const { water, run } = streamScene(minX, maxX)
    run(20)
    for (const x of spots) {
      const deepest = Math.max(...[-0.4, -0.2, 0, 0.2, 0.4].map((d) => water.sim.depthAt(x, zAt(x, d))))
      expect(deepest, `depth at x=${x}`).toBeGreaterThan(0.015)
      expect(deepest, `depth at x=${x}`).toBeLessThan(0.2)
      expect(water.sim.depthAt(x, zAt(x, halfWidth(x) + 2.2))).toBe(0)
    }
  })

  it('carries a floating stick downstream', () => {
    const { world, run } = streamScene(56, 72)
    const stick = world.addItem({ id: 1, kind: 'stick', variant: 0, scale: 0.8 }, { x: 60, y: terrainHeight(60, centerZ(60)) + 0.2, z: centerZ(60) }, LEVEL)
    run(15)
    expect(stick.body.translation().x).toBeGreaterThan(60.4)
  })
})
