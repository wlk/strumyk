import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../src/config/settings'
import { Environment } from '../src/game/systems/environment'
import { Skies, type WeatherEvent } from '../src/game/systems/skies'
import { loadRapier } from '../src/physics/physicsWorld'
import { ofType, startSession, type Session } from './session'
import { TestRelay, together, walker, type Walker } from './roomRelay'

const changing: Settings = { ...DEFAULT_SETTINGS, weatherChanges: true }
const MINUTE = 60

/** Only the weather goes on: minutes of everything else would take too long. Returns the first change. */
const wait = (sim: Session['sim'], seconds: number): WeatherEvent | null => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    sim.get(Skies).step()
    const [event] = ofType(sim.takeEvents(), 'weather')
    if (event) return event
  }
  return null
}

describe('weather that changes by itself', () => {
  let session: Session
  beforeAll(async () => { session = await startSession(changing) }, 60_000)

  it('leaves a new walk some minutes of the weather it began with, and comes slowly', () => {
    const { sim, run } = session
    expect(wait(sim, 2 * MINUTE)).toBeNull()
    const before = sim.environment
    const event = wait(sim, 4 * MINUTE)
    expect(event).not.toBeNull()
    expect(event!.weather).not.toBe('fog')
    // The game shows it in the settings, and tells every system: that must not make it come at once.
    sim.configure({ ...changing, weather: event!.weather, intensity: event!.intensity, volume: 0.3 })
    run(2)
    const goal = Math.abs(sim.targetEnvironment.fogDensity - before.fogDensity)
    expect(goal).toBeGreaterThan(0.002)
    const early = Math.abs(sim.environment.fogDensity - before.fogDensity)
    expect(early).toBeGreaterThan(0)
    expect(early).toBeLessThan(goal * 0.15)
    // One can walk through it: a minute later most of it has come.
    for (let t = 0; t < 70; t += 1 / 60) sim.get(Environment).step()
    expect(Math.abs(sim.environment.fogDensity - before.fogDensity)).toBeGreaterThan(goal * 0.85)
  })

  it('what somebody chooses comes at once, and stays for some minutes', () => {
    const { sim, run } = session
    sim.configure({ ...changing, weather: 'rain', intensity: 0.8 })
    run(3)
    expect(sim.environment.rainRate).toBeGreaterThan(0.7)
    expect(wait(sim, 2 * MINUTE)).toBeNull()
    expect(wait(sim, 4 * MINUTE)?.weather).not.toBe('rain')
  })

  it('does not change where the player switched that off', () => {
    const { sim } = session
    sim.configure({ ...changing, weatherChanges: false })
    expect(wait(sim, 30 * MINUTE)).toBeNull()
  })
})

describe('weather that changes by itself in a room', () => {
  beforeAll(loadRapier)

  const enter = (count: number): { readonly relay: TestRelay; readonly walkers: readonly Walker[] } => {
    const relay = new TestRelay()
    const walkers = Array.from({ length: count }, (_, n) => walker({ weatherChanges: true }, 3 + n))
    walkers.forEach((each, n) => {
      each.enter(relay, { build: 'test', key: null, create: n === 0 })
      relay.deliver()
    })
    together(relay, walkers, 0.5)
    return { relay, walkers }
  }
  /** Only the weather of these players goes on for so long. */
  const skies = (walkers: readonly Walker[], seconds: number): void => { for (let t = 0; t < seconds; t += 1 / 60) for (const { sim } of walkers) sim.get(Skies).step() }

  it('is the same for all: the first player decides, and it comes slowly to everybody', () => {
    const { relay, walkers } = enter(2)
    const [a, b] = walkers as [Walker, Walker]
    skies(walkers, 4 * MINUTE + 5)
    together(relay, walkers, 1)
    expect(ofType(a.heard, 'weather')).toHaveLength(1)
    expect(ofType(b.heard, 'weather')).toHaveLength(0)
    expect(a.climate.weather).not.toBe('fog')
    expect(b.climate).toEqual(a.climate)
    // The music takes its time as well.
    expect(b.turned).toEqual(['found', 'byItself'])
    expect(b.sim.targetEnvironment).toEqual(a.sim.targetEnvironment)
    const [now, goal] = [b.sim.environment, b.sim.targetEnvironment]
    expect(Math.abs(now.fogDensity - goal.fogDensity)).toBeGreaterThan(0.001)
  }, 60_000)

  it('goes on with the second player while the tab of the first one is hidden', () => {
    const { relay, walkers } = enter(2)
    const [a, b] = walkers as [Walker, Walker]
    skies([b], 4 * MINUTE + 5)
    expect(b.sim.environment).toEqual(b.sim.targetEnvironment)
    skies([b], 25)
    b.step()
    relay.deliver()
    a.step()
    expect(ofType(b.heard, 'weather')).toHaveLength(1)
    expect(a.climate).toEqual(b.climate)
    expect(a.climate.weather).not.toBe('fog')
  }, 60_000)

  it('stops for all when one of them switches it off', () => {
    const { relay, walkers } = enter(2)
    const [a, b] = walkers as [Walker, Walker]
    b.change({ weatherChanges: false })
    relay.deliver()
    expect(a.turned).toEqual(['chosen'])
    expect(a.climate.weatherChanges).toBe(false)
    skies(walkers, 10 * MINUTE)
    together(relay, walkers, 0.2)
    expect(a.climate.weather).toBe('fog')
    expect(b.climate).toEqual(a.climate)
  }, 60_000)
})
