import { beforeAll, describe, expect, it } from 'vitest'
import type { Simulation } from '../src/game/simulation'
import type { BootMark } from '../src/sim/bootMarks'
import { zAt } from '../src/world/stream'
import { terrainMasks, terrainNormal } from '../src/world/terrain'
import { ofType, startSession, type Session } from './session'

let sim: Simulation
let run: Session['run']

describe('without snow', () => {
  beforeAll(async () => { ({ sim, run } = await startSession({ season: 'autumn', weather: 'overcast' })) }, 60_000)

  const marksWhere = (wanted: (bare: number) => boolean): readonly BootMark[] => {
    // Level ground of one kind, far enough from the water, with nothing lying on it.
    for (let x = 40; x < 100; x += 0.4) for (let d = 1.2; d < 6; d += 0.2) {
      const z = zAt(x, -d)
      const kinds = [0, 0.4, 0.8, 1.2, 1.6].map((dx) => { const m = terrainMasks(x + dx, z); return Math.max(m.sand, m.soil) })
      if (!kinds.every(wanted) || terrainNormal(x + 0.8, z)[1] < 0.9 || sim.water.sim.depthAt(x, z) > 0) continue
      sim.player.teleport(x, z)
      run(0.2, { yaw: -Math.PI / 2 })
      const before = sim.marks.total
      const start = sim.player.feet.x
      run(0.7, { yaw: -Math.PI / 2, forward: 1 })
      if (sim.player.feet.x - start > 0.9 && !sim.player.standsOnWood) return sim.marks.slots.slice(before, sim.marks.total).filter((m) => m !== null)
    }
    throw new Error('No such ground')
  }

  it('boots leave prints in bare earth and only press leaves flat', () => {
    const [earth, leaves] = [marksWhere((bare) => bare > 0.7), marksWhere((bare) => bare < 0.02)]
    expect(earth.length).toBeGreaterThan(0)
    expect(leaves.length).toBeGreaterThan(0)
    for (const mark of earth) expect(mark.earth).toBeGreaterThan(0.3)
    for (const mark of leaves) expect(mark).toMatchObject({ snow: 0, earth: 0 })
  })

  it('there is no ice to break', () => {
    const x = 64
    sim.player.teleport(x, zAt(x, -1.6))
    run(0.2, { yaw: Math.PI })
    expect(sim.footwork.kickTarget()?.type).not.toBe('ice')
    sim.footwork.kick()
    expect(ofType(run(0.8, { yaw: Math.PI, forward: 1 }), 'ice')).toHaveLength(0)
  })
})
