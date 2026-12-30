import { DEFAULT_SETTINGS, type Settings } from '../src/config/settings'
import { levelDistance } from '../src/core/math'
import { Simulation, type GameEvent } from '../src/game/simulation'
import type { Moment, SystemType } from '../src/game/systems/stage'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE, type MoveIntent } from '../src/player/player'
import { createLayout } from '../src/world/layout'

export const ofType = <T extends GameEvent['type']>(events: readonly GameEvent[], type: T) => events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type)

export const STANDS: Moment = { intent: IDLE, pitch: -0.6 }
/**
 * Only these parts of the game go on for so long, while the player stands there. Minutes of the whole forest would take minutes, and most
 * of it has nothing to do with what is tested. Whatever happens meanwhile waits for `takeEvents`.
 */
export const goesOn = (sim: Simulation, parts: readonly SystemType<{ readonly step: (moment: Moment) => void }>[], seconds: number, moment = STANDS): void => {
  const systems = parts.map((part) => sim.get(part))
  for (let t = 0; t < seconds; t += STEP) for (const system of systems) system.step(moment)
}

/** The whole game in one season, ready to be played by a test. The weather stays as it is, unless the test wants something else. */
export const startSession = async (settings: Partial<Settings>) => {
  await loadRapier()
  const sim = new Simulation(createLayout(7), { ...DEFAULT_SETTINGS, weatherChanges: false, ...settings }, { settleSeconds: 1.5, waterSeconds: 2 })
  const run = (seconds: number, intent: Partial<MoveIntent> = {}, pitch = -0.6): readonly GameEvent[] => {
    const events: GameEvent[] = []
    for (let t = 0; t < seconds; t += STEP) {
      sim.step({ ...IDLE, ...intent }, pitch)
      events.push(...sim.takeEvents())
    }
    return events
  }
  /** Things also break the ice on their own, somewhere else. */
  const iceNear = (events: readonly GameEvent[]) =>
    ofType(events, 'ice').filter(({ position }) => levelDistance(position, sim.player.feet) < 2.5)
  return { sim, run, iceNear }
}
export type Session = Awaited<ReturnType<typeof startSession>>
