import { DEFAULT_SETTINGS } from '../src/config/settings'
import { readWalk, writeWalk, type SavedWalk } from '../src/game/savedWalk'
import { Simulation, type WarmUp } from '../src/game/simulation'
import { STEP } from '../src/physics/physicsWorld'
import { IDLE, type MoveIntent } from '../src/player/player'
import { createLayout } from '../src/world/layout'
import { halfWidth, zAt } from '../src/world/stream'

export const layout = createLayout()
export const WARM_UP: WarmUp = { settleSeconds: 0.5, waterSeconds: 1 }
export const VIEW = { yaw: 2, pitch: -0.4 }
/** A dam on the floodplain. */
export const DAM = 70

export interface Point { readonly x: number; readonly y: number; readonly z: number }
export const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

export const run = (sim: Simulation, seconds: number, intent: Partial<MoveIntent> = {}): void => {
  for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, ...intent }, 0)
}
export const level = (sim: Simulation, x: number): number => sim.water.sim.surfaceAt(x, zAt(x, 0))!
export const thing = (sim: Simulation, id: number) => sim.physics.items.get(id)!
export const at = (sim: Simulation, id: number): Point => { const { x, y, z } = thing(sim, id).body.translation(); return { x, y, z } }

export const start = (shovelSpot = 0): Simulation => new Simulation(layout, DEFAULT_SETTINGS, WARM_UP, shovelSpot)
/** Through the text in the browser, and into a new game. */
export const reload = (walk: SavedWalk): Simulation => new Simulation(layout, DEFAULT_SETTINGS, WARM_UP, 5, readWalk(writeWalk(walk), layout)!)

/** Soil across the stream, and the pond that it would hold back after some minutes. Returns how high the stream stood before. */
export const buildDam = (sim: Simulation): number => {
  const free = level(sim, DAM - 1.5)
  for (let d = -2.6; d <= 2.6; d += 0.2) for (let n = 0; n < 3; n++) sim.ground.heap(DAM, zAt(DAM, d), 0.03)
  const { sim: water } = sim.water
  for (let i = water.columnAt(DAM - 9); i < water.columnAt(DAM - 0.5); i++) {
    const x = water.minX + (i + 0.5) * water.cell
    for (let d = -halfWidth(x); d <= halfWidth(x); d += water.cell) {
      const c = water.indexAt(x, zAt(x, d))
      water.addWater(c, free + 0.12 - water.bed[c]! - water.depth[c]!)
    }
  }
  return free
}
