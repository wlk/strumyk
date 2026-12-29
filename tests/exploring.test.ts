import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { Simulation, type GameEvent } from '../src/game/simulation'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { NOTICES } from '../src/ui/messages'
import { MOUNTAIN } from '../src/world/land/mountain'
import { createLayout } from '../src/world/layout'
import { START } from '../src/world/places'
import { NO_SIGHTS, seeSights } from '../src/world/sights'
import { placeIn, TOWER, type Frame } from '../src/world/site'
import { zAt } from '../src/world/stream'
import { SITE_LEVEL } from '../src/world/terrain'

/** Far away from the ruins. */
const START_FRAME: Frame = { x: START.x, z: zAt(START.x, START.distance), yaw: 0 }
const at = (frame: Frame, a: number, b: number, y: number) => {
  const [x, z] = placeIn(frame, a, b)
  return { x, y, z }
}
const ON_TOP = at(TOWER, 1.8, -1.8, SITE_LEVEL + TOWER.floors[2])
const AT_THE_DOOR = at(TOWER, TOWER.door, -5, SITE_LEVEL)

describe('sights', () => {
  it('are nothing special at the beginning of the walk', () => {
    expect(seeSights(NO_SIGHTS, { x: START.x, y: 0, z: zAt(START.x, START.distance) })).toEqual({ seen: NO_SIGHTS, news: [] })
  })

  it('are told once, and what was seen before stays untouched', () => {
    const first = seeSights(NO_SIGHTS, AT_THE_DOOR)
    expect(first.news).toEqual(['tower'])
    expect(seeSights(first.seen, AT_THE_DOOR).news).toEqual([])
    expect(NO_SIGHTS.size).toBe(0)
  })

  it('at the top is the view over the stream', () => {
    expect(seeSights(seeSights(NO_SIGHTS, AT_THE_DOOR).seen, ON_TOP).news).toEqual(['view'])
  })

  it('all have a text, and the one for the tower says that there is a way in', () => {
    expect(NOTICES.tower).toMatch(/door is open/)
    expect(NOTICES.view).toMatch(/stream/)
  })
})

describe('exploring the ruins', () => {
  let sim: Simulation
  const run = (seconds: number, intent = IDLE, pitch = 0): readonly GameEvent[] => {
    const events: GameEvent[] = []
    for (let t = 0; t < seconds; t += STEP) {
      sim.step(intent, pitch)
      events.push(...sim.takeEvents())
    }
    return events
  }
  const stand = (frame: Frame, a: number, b: number): void => sim.player.teleport(...placeIn(frame, a, b))
  const towards = (frame: Frame, a: number, b: number) => {
    const [x, z] = placeIn(frame, a, b)
    const { feet } = sim.player
    return { ...IDLE, yaw: Math.atan2(feet.x - x, feet.z - z) }
  }
  const surfaces = (events: readonly GameEvent[]): readonly string[] => events.flatMap((event) => (event.type === 'step' ? [event.surface] : []))
  const notices = (events: readonly GameEvent[]): readonly string[] => events.flatMap((event) => (event.type === 'notice' ? [event.notice] : []))

  beforeAll(async () => {
    await loadRapier()
    sim = new Simulation(createLayout(), { ...DEFAULT_SETTINGS, season: 'winter' }, { settleSeconds: 0.5, waterSeconds: 0.2 })
  }, 60_000)

  it('tells about the tower in front of it, and only once', () => {
    stand(TOWER, TOWER.door, -4.4)
    expect(notices(run(1))).toEqual(['tower'])
    expect(notices(run(1))).toEqual([])
  })

  it('steps sound of snow outside, and not in the tower', () => {
    const heard = surfaces(run(2.6, { ...towards(TOWER, TOWER.door, 0), forward: 1 }))
    expect(heard[0]).toBe('snow')
    expect(heard.at(-1)).not.toBe('snow')
  })

  it('steps sound of stone on the stairs', () => {
    stand(TOWER, -2.1, TOWER.inner - TOWER.stairs / 2)
    expect(surfaces(run(2, { ...towards(TOWER, 1.9, TOWER.inner - TOWER.stairs / 2), forward: 1 }))).toContain('stone')
  })

  it('jackdaws fly up when somebody comes, once, and are back when nobody was there for a while', () => {
    const flushes = (events: readonly GameEvent[]): number => events.filter(({ type }) => type === 'flush').length
    expect(sim.birdsUp).not.toBeNull()
    stand(START_FRAME, 0, 0)
    run(0.5)
    expect(sim.birdsUp).toBeNull()
    stand(TOWER, TOWER.door, -4.4)
    expect(flushes(run(0.5))).toBe(1)
    expect(flushes(run(0.5))).toBe(0)
  })

  it('nobody digs in the ruins', () => {
    expect(sim.gear.hands.take(sim.shovelId)).toBe('held')
    stand(TOWER, TOWER.door, -1.5)
    run(0.4, towards(TOWER, TOWER.door, 2), -1.1)
    sim.gear.primaryStart()
    const events = run(1, towards(TOWER, TOWER.door, 2), -1.1)
    sim.gear.primaryEnd({ x: 0, y: 0, z: 0 })
    expect(notices(events)).toContain('masonry')
    expect(events.some((event) => event.type === 'soil')).toBe(false)
    sim.gear.putDown()
  })

  it('nobody digs far away from the stream either, and the shovel says why', () => {
    expect(sim.gear.hands.take(sim.shovelId)).toBe('held')
    sim.teleport(MOUNTAIN.x + 2, MOUNTAIN.z + 2)
    run(0.4, IDLE, -1.1)
    sim.gear.primaryStart()
    const events = run(1, IDLE, -1.1)
    sim.gear.primaryEnd({ x: 0, y: 0, z: 0 })
    expect(notices(events)).toEqual(['stony'])
    // The top of the mountain is bare: no word about brambles.
    expect(NOTICES.stony).toMatch(/stones.*Dig closer to the stream/)
    sim.gear.putDown()
    stand(START_FRAME, 0, 0)
  })
})
