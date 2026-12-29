import { beforeAll, describe, expect, it } from 'vitest'
import { levelDistance } from '../src/core/math'
import type { Item } from '../src/physics/physicsWorld'
import { zAt } from '../src/world/stream'
import { startSession, type Session } from './session'

let session: Session
beforeAll(async () => { session = await startSession({}) }, 60_000)

/** The two logs in the shallow water of location 2, by their number among the logs of the photos, and where the player stands to see them. */
const IN_THE_STREAM = [7, 8] as const
const VIEWPOINT = { x: 66, aside: 5 } as const
/** Whatever arrives with the player has come to rest by then, seconds. Dry wood needed a quarter of a minute to lift off, so the water gets a whole one. */
const SETTLED = 4
const WATCHED = 56

describe('the logs of the photos', () => {
  it('the old wood in the shallow water of location 2 stays where the photo shows it: the water there is too shallow to lift it', () => {
    const { sim, run } = session
    sim.teleport(VIEWPOINT.x, zAt(VIEWPOINT.x, VIEWPOINT.aside))
    const logs = IN_THE_STREAM.map((id): Item => sim.physics.items.get(id)!)
    run(SETTLED)
    const lay = logs.map(({ body }) => body.translation())
    for (const { kind, body } of logs) {
      const { x, z } = body.translation()
      expect(kind).toBe('log')
      expect(sim.water.sim.depthAt(x, z)).toBeGreaterThan(0.03)
    }
    run(WATCHED)
    logs.forEach(({ id, body }, n) => {
      const now = body.translation()
      expect(levelDistance(now, lay[n]!), `log ${id}`).toBeLessThan(0.05)
    })
  }, 300_000)
})
