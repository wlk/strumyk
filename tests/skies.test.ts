import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../src/config/settings'
import { longest } from '../src/config/spells'
import { Environment } from '../src/game/systems/environment'
import { Skies, type WeatherEvent } from '../src/game/systems/skies'
import { loadRapier } from '../src/physics/physicsWorld'
import { goesOn, ofType, startSession, type Session } from './session'
import { AT_ONCE, TestRelay, together, walker, type Walker } from './roomRelay'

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
    goesOn(sim, [Environment], 70)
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

  it('is known to be on its way until somebody chooses it, or finds it like that', () => {
    const { sim } = session
    const environment = sim.get(Environment)
    const calm: Settings = { ...changing, weather: 'overcast', intensity: 0.5, wind: 0.1 }
    sim.configure(calm)
    expect(environment.isDrifting).toBe(false)
    const comes = (): void => {
      sim.get(Skies).follow({ weather: 'rain', intensity: 0.9 })
      sim.configure({ ...calm, weather: 'rain', intensity: 0.9, wind: 0.6 })
      expect(environment.isDrifting).toBe(true)
    }
    comes()
    sim.get(Skies).choose()
    expect(environment.isDrifting).toBe(false)
    comes()
    sim.settleEnvironment()
    expect(environment.isDrifting).toBe(false)
  })

  it('wind and stream answer at once while a shower is on its way, and the shower stays what it was', () => {
    const { sim, run } = session
    sim.configure({ ...changing, weather: 'overcast', intensity: 0.5, wind: 0.1 })
    sim.settleEnvironment()
    sim.get(Skies).follow({ weather: 'rain', intensity: 0.9 })
    sim.configure({ ...changing, weather: 'rain', intensity: 0.9, wind: 0.1 })
    run(1)
    sim.configure({ ...changing, weather: 'rain', intensity: 0.9, wind: 0.6 })
    run(3)
    expect(sim.environment.wind).toBeGreaterThan(sim.targetEnvironment.wind * 0.85)
    expect(sim.environment.rainRate).toBeLessThan(sim.targetEnvironment.rainRate * 0.3)
    // It is over when it would have been over anyway.
    expect(wait(sim, longest('rain') - 10)).toBeNull()
    expect(wait(sim, 20)?.weather).not.toBe('rain')
  })

  it('whoever chooses the weather that is just coming has it at once, and for as long as any other choice', () => {
    const { sim, run } = session
    sim.configure({ ...changing, weather: 'overcast' })
    sim.settleEnvironment()
    sim.get(Skies).follow({ weather: 'rain', intensity: 0.9 })
    sim.configure({ ...changing, weather: 'rain', intensity: 0.9 })
    run(1)
    expect(sim.environment.rainRate).toBeLessThan(0.1)
    // Nothing is different in the settings.
    sim.get(Skies).choose()
    run(3)
    expect(sim.environment.rainRate).toBeGreaterThan(0.8)
    expect(wait(sim, 4 * MINUTE - 10)).toBeNull()
    expect(wait(sim, 20)).not.toBeNull()
  })

  it('leaves the player what they like, however they hear of a shower that nobody chose', () => {
    const { sim } = session
    const next = (): number => wait(sim, 12 * MINUTE)!.intensity
    for (const begins of [true, false]) {
      sim.configure({ ...changing, weather: 'overcast', intensity: 0.5 })
      sim.get(Skies).follow({ weather: 'rain', intensity: 1 }, begins)
      sim.configure({ ...changing, weather: 'rain', intensity: 1, wind: 0.4 })
      // More than this only for those who like it strong.
      expect(next(), `${begins}`).toBeLessThanOrEqual(0.7)
    }
  })

  it('does not change where the player switched that off', () => {
    const { sim } = session
    sim.configure({ ...changing, weatherChanges: false })
    expect(wait(sim, 30 * MINUTE)).toBeNull()
  })
})

describe('weather that changes by itself in a room', () => {
  beforeAll(loadRapier)

  const player = (spot: number, settings: Partial<Settings> = {}): Walker => walker({ weatherChanges: true, ...settings }, spot, null, AT_ONCE)
  const enter = (count: number): { readonly relay: TestRelay; readonly walkers: readonly Walker[] } => {
    const relay = new TestRelay()
    const walkers = Array.from({ length: count }, (_, n) => player(3 + n))
    walkers.forEach((each, n) => {
      each.enter(relay, { build: 'test', key: null, create: n === 0 })
      relay.deliver()
    })
    together(relay, walkers, 0.2)
    return { relay, walkers }
  }
  /** Only the weather of these players goes on for so long. */
  const skies = (walkers: readonly Walker[], seconds: number): void => walkers.forEach(({ sim }) => goesOn(sim, [Skies], seconds))
  /** The same, and what they see of it comes or goes. */
  const pass = (walkers: readonly Walker[], seconds: number): void => walkers.forEach(({ sim }) => goesOn(sim, [Skies, Environment], seconds))

  it('is the same for all: the first player decides, and it comes slowly to everybody', () => {
    const { relay, walkers } = enter(2)
    const [a, b] = walkers as [Walker, Walker]
    skies(walkers, 4 * MINUTE + 5)
    together(relay, walkers, 0.2)
    expect(ofType(a.heard, 'weather')).toHaveLength(1)
    expect(ofType(b.heard, 'weather')).toHaveLength(0)
    expect(a.climate.weather).not.toBe('fog')
    expect(b.climate).toEqual(a.climate)
    expect(b.turned).toEqual([{ byItself: false, atOnce: true }, { byItself: true, atOnce: false }])
    // The music takes its time as well.
    for (const { sim } of walkers) expect(sim.get(Environment).isDrifting).toBe(true)
    expect(b.sim.targetEnvironment).toEqual(a.sim.targetEnvironment)
    const [now, goal] = [b.sim.environment, b.sim.targetEnvironment]
    expect(Math.abs(now.fogDensity - goal.fogDensity)).toBeGreaterThan(0.001)
  }, 60_000)

  it('goes on with the second player while the tab of the first one is hidden', () => {
    const { relay, walkers } = enter(2)
    const [a, b] = walkers as [Walker, Walker]
    // Until then it could still be the fog of the first one, which was there when the second one came.
    skies([b], longest('fog') + 5)
    expect(b.sim.environment).toEqual(b.sim.targetEnvironment)
    skies([b], 25)
    b.step()
    relay.deliver()
    a.step()
    expect(ofType(b.heard, 'weather')).toHaveLength(1)
    expect(a.climate).toEqual(b.climate)
    expect(a.climate.weather).not.toBe('fog')
  }, 60_000)

  it('comes at once to all when one of them chooses it while it is still on its way', () => {
    const { relay, walkers } = enter(2)
    const [a, b] = walkers as [Walker, Walker]
    a.sim.get(Skies).hurry()
    together(relay, walkers, 0.2)
    expect(b.climate.weather).not.toBe('fog')
    const away = ({ sim }: Walker): number => Math.abs(sim.environment.fogDensity - sim.targetEnvironment.fogDensity)
    const before = away(a)
    b.change({ weather: b.climate.weather })
    together(relay, walkers, 0.1)
    pass(walkers, 3)
    for (const each of walkers) expect(away(each)).toBeLessThan(before * 0.2)
    // And it stays for as long as whatever somebody chooses.
    const heard = ofType(a.heard, 'weather').length
    skies(walkers, 4 * MINUTE - 10)
    together(relay, walkers, 0.2)
    expect(ofType(a.heard, 'weather')).toHaveLength(heard)
  }, 60_000)

  it('leaves a newcomer the strength that they like, however heavy the shower is that they come into', () => {
    const relay = new TestRelay()
    const [a, b] = [player(3), player(4)]
    a.enter(relay, { build: 'test', key: null, create: true })
    relay.deliver()
    a.change({ weather: 'rain', intensity: 1 })
    b.enter(relay, { build: 'test', key: null, create: false })
    relay.deliver()
    together(relay, [a, b], 0.5)
    expect(b.climate).toMatchObject({ weather: 'rain', intensity: 1 })
    a.leave()
    relay.deliver()
    // What comes next is as strong as ever: more than this only for those who like it strong.
    const next = wait(b.sim, 12 * MINUTE)
    expect(next).not.toBeNull()
    expect(next!.intensity).toBeLessThanOrEqual(0.7)
  }, 60_000)

  it('is told to whoever comes in later as what it is: chosen by somebody, or come by itself', () => {
    const relay = new TestRelay()
    const [a, b, c] = [3, 4, 5].map((spot) => player(spot)) as [Walker, Walker, Walker]
    const enters = (who: Walker, create = false): void => {
      who.enter(relay, { build: 'test', key: null, create })
      relay.deliver()
      together(relay, [a, b, c], 0.2)
    }
    enters(a, true)
    a.change({ weather: 'overcast', intensity: 0.9 })
    enters(b)
    expect(b.turned).toEqual([{ byItself: false, atOnce: true }])
    a.sim.get(Skies).hurry()
    together(relay, [a, b], 0.3)
    expect(b.turned.slice(1)).toEqual([{ byItself: true, atOnce: false }])
    // Somebody changes the season: that is no choice of the weather. The one who tells the newcomer has only heard of it all.
    a.change({ season: 'autumn' })
    together(relay, [a, b], 0.3)
    a.leave()
    relay.deliver()
    enters(c)
    expect(c.climate).toEqual(b.climate)
    expect(c.turned).toEqual([{ byItself: true, atOnce: true }])
  }, 60_000)

  /** Three players, of whom two are in the room; it rains there, and nobody has chosen that. */
  const inRain = () => {
    const relay = new TestRelay()
    const [a, b, c] = [3, 4, 5].map((spot) => player(spot, { season: 'autumn', weather: 'fog' })) as [Walker, Walker, Walker]
    const enters = (who: Walker, create = false): void => {
      who.enter(relay, { build: 'test', key: null, create })
      relay.deliver()
      together(relay, [a, b, c], 0.2)
    }
    enters(a, true)
    enters(b)
    for (let n = 0; n < 20 && a.climate.weather !== 'rain'; n++) {
      a.sim.get(Skies).hurry()
      together(relay, [a, b], 0.1)
    }
    for (const { now } of [a, b]) expect(now).toMatchObject({ climate: { season: 'autumn', weather: 'rain' }, byItself: true })
    return { relay, a, b, c, enters }
  }

  it('stays nobody\'s choice for all, also when somebody changes the season and it snows instead', () => {
    const { relay, a, b, c, enters } = inRain()
    b.change({ season: 'winter' })
    together(relay, [a, b], 0.2)
    expect(a.climate).toMatchObject({ season: 'winter', weather: 'snow' })
    expect(a.now).toEqual(b.now)
    // Somebody waits for the season: it is there within seconds, for all of them.
    pass([a, b], 3)
    for (const { sim } of [a, b]) expect(sim.environment.snowRate).toBeGreaterThan(sim.targetEnvironment.snowRate * 0.9)
    // The season is the choice of the one who changed it, and the snow of nobody.
    expect(b.saved).toMatchObject({ season: 'winter', weather: 'fog', intensity: 0.5 })
    expect(a.saved).toMatchObject({ season: 'autumn', weather: 'fog', intensity: 0.5 })
    enters(c)
    expect(c.turned).toEqual([{ byItself: true, atOnce: true }])
    a.leave()
    relay.deliver()
    expect(a.saved).toMatchObject({ season: 'winter', weather: 'fog', intensity: 0.5 })
    // What then comes by itself is nobody's either.
    b.sim.get(Skies).hurry()
    together(relay, [b, c], 0.2)
    for (const { saved } of [b, c]) expect(saved).toMatchObject({ weather: 'fog', intensity: 0.5 })
  }, 60_000)

  it('is what it was for all when somebody moves the wind just as another one is on its way', () => {
    const { relay, a, b } = inRain()
    const rain = b.climate
    // The rain is only coming up, and goes on like that, while the wind is there at once.
    b.change({ wind: 0.8 })
    together(relay, [a, b], 0.1)
    pass([a, b], 3)
    for (const { sim } of [a, b]) {
      expect(sim.environment.wind).toBeGreaterThan(sim.targetEnvironment.wind * 0.85)
      expect(sim.environment.rainRate).toBeLessThan(sim.targetEnvironment.rainRate * 0.5)
    }
    a.sim.get(Skies).hurry()
    a.step()
    expect(a.climate.weather).not.toBe('rain')
    b.change({ wind: 0.9 })
    relay.deliver()
    for (const { now, saved } of [a, b]) {
      expect(now).toEqual({ climate: { ...rain, wind: 0.9 }, byItself: true })
      expect(saved).toMatchObject({ weather: 'fog', intensity: 0.5 })
    }
    // Somebody wants the weather that is there: then it is chosen, also for the others.
    b.change({ weather: 'rain' })
    relay.deliver()
    for (const { now } of [a, b]) expect(now).toEqual({ climate: { ...rain, wind: 0.9 }, byItself: false })
    expect(b.saved).toMatchObject({ weather: 'rain', intensity: rain.intensity })
    expect(a.saved).toMatchObject({ weather: 'fog', intensity: 0.5 })
  }, 60_000)

  it('comes as slowly to all when one of them switches it off meanwhile', () => {
    const { relay, walkers } = enter(2)
    const [a, b] = walkers as [Walker, Walker]
    a.sim.get(Skies).hurry()
    together(relay, walkers, 0.2)
    b.change({ weatherChanges: false })
    together(relay, walkers, 0.1)
    pass(walkers, 3)
    const [one, other] = [a.sim.environment, b.sim.environment]
    expect(Math.abs(one.fogDensity - a.sim.targetEnvironment.fogDensity)).toBeGreaterThan(0.001)
    expect(Math.abs(one.fogDensity - other.fogDensity)).toBeLessThan(1e-4)
  }, 60_000)

  it('stops for all when one of them switches it off', () => {
    const { relay, walkers } = enter(2)
    const [a, b] = walkers as [Walker, Walker]
    b.change({ weatherChanges: false })
    relay.deliver()
    expect(a.turned).toEqual([{ byItself: false, atOnce: false }])
    expect(a.climate.weatherChanges).toBe(false)
    skies(walkers, 10 * MINUTE)
    together(relay, walkers, 0.2)
    expect(a.climate.weather).toBe('fog')
    expect(b.climate).toEqual(a.climate)
  }, 60_000)
})
