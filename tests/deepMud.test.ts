import { beforeAll, describe, expect, it } from 'vitest'
import type { Vec3 } from '../src/core/math'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { readWalk, writeWalk } from '../src/game/savedWalk'
import { Simulation, type GameEvent } from '../src/game/simulation'
import { mireAt } from '../src/world/mires'
import { placeIn } from '../src/world/site'
import { halfWidth, zAt } from '../src/world/stream'
import { WALLOWS } from '../src/world/wallow'
import { layout, run as pass, thing, VIEW, WARM_UP } from './savedWalks'
import { ofType, startSession, type Session } from './session'

/** The way along the bend at 82.5 m, metres. Its bank is muddy; so far from the water there are only leaves. */
const [FROM, TO] = [80.6, 84.2]
const [MUD, LEAVES] = [0.6, 3.6]
const spotAt = (x: number, fromWater: number): readonly [x: number, z: number] => [x, zAt(x, -(halfWidth(x) + fromWater))]
/** Time between two looks at where the way goes, and how far ahead somebody looks: seconds and metres. */
const LOOK = { every: 0.1, ahead: 0.4 } as const
/** Nobody needs longer for this way, seconds. */
const LONG = 6

let sim: Simulation
let run: Session['run']

/** Somebody walks along the bank, always so far from the water: what happened, how fast they were, and the marks of their boots. */
const walk = (fromWater: number, to = TO) => {
  sim.player.teleport(...spotAt(FROM, fromWater))
  run(0.5)
  const [begun, first] = [sim.player.distanceWalked, sim.marks.total]
  const events: GameEvent[] = []
  let seconds = 0
  for (; sim.player.feet.x < to && seconds < LONG; seconds += LOOK.every) {
    const { x, z } = sim.player.feet
    const [aheadX, aheadZ] = spotAt(x + LOOK.ahead, fromWater)
    events.push(...run(LOOK.every, { yaw: Math.atan2(x - aheadX, z - aheadZ), forward: 1 }))
  }
  return { events, speed: (sim.player.distanceWalked - begun) / seconds, marks: sim.marks.slots.slice(first, sim.marks.total).filter((mark) => mark !== null) }
}
const surfaces = (events: readonly GameEvent[]): ReadonlySet<string> => new Set(ofType(events, 'step').map(({ surface }) => surface))

describe('deep mud on the bank', () => {
  beforeAll(async () => { ({ sim, run } = await startSession({ season: 'lateAutumn', weather: 'clear' })) }, 60_000)

  it('is where these tests walk', () => {
    for (let x = FROM; x < TO; x += 0.2) {
      expect(mireAt(...spotAt(x, MUD))).toBeGreaterThan(0.45)
      expect(mireAt(...spotAt(x, LEAVES))).toBe(0)
    }
  })

  it('slows nobody down', () => {
    const [mud, leaves] = [walk(MUD), walk(LEAVES)]
    expect(mud.speed).toBeGreaterThan(1.2)
    expect(mud.speed).toBeGreaterThan(leaves.speed * 0.97)
  })

  it('holds nobody: a jump and every direction lead out of it', () => {
    for (const yaw of [0, 1, 2, 3, 4, 5]) {
      sim.player.teleport(...spotAt(82.5, MUD))
      run(0.5, { yaw })
      const { x, y, z } = sim.player.feet
      run(0.2, { yaw, forward: 1, jump: true })
      expect(sim.player.feet.y).toBeGreaterThan(y + 0.15)
      run(1.2, { yaw, forward: 1 })
      expect(Math.hypot(sim.player.feet.x - x, sim.player.feet.z - z)).toBeGreaterThan(1.2)
    }
  })

  it('squelches under every step, and fallen leaves beside it rustle', () => {
    expect(surfaces(walk(MUD).events)).toEqual(new Set(['mud']))
    expect(surfaces(walk(LEAVES).events)).toEqual(new Set(['leaves']))
  })

  it('takes the full print of every boot, however dry the weather is', () => {
    const { marks } = walk(MUD)
    expect(marks.length).toBeGreaterThan(3)
    for (const { earth } of marks) expect(earth).toBeGreaterThan(0.75)
  })

  it('is the same where boars wallow: nobody gets slower there, and it squelches', () => {
    for (const { frame, long } of WALLOWS) {
      const [x, z] = placeIn(frame, -long, -0.15)
      sim.player.teleport(x, z)
      run(0.5)
      const begun = sim.player.distanceWalked
      // To its far end and not beyond, where there are leaves again.
      const seconds = (2 * long) / 2.1
      const events = run(seconds, { yaw: frame.yaw - Math.PI / 2, forward: 1 })
      expect((sim.player.distanceWalked - begun) / seconds).toBeGreaterThan(1.2)
      expect(sim.player.feet.x - x).toBeGreaterThan(long)
      // In the middle of it rain may stand.
      expect([...surfaces(events)].filter((surface) => surface !== 'water')).toEqual(['mud'])
    }
  })

  it('carries what lay there in a walk from before, when the ground was higher', () => {
    const [x, z] = spotAt(82.4, MUD)
    const ground = sim.ground.heightAt(x, z)
    const walk = sim.remember(VIEW)
    const stone = walk.things.find(({ id }) => layout.items[id]!.kind === 'rock' && sim.physics.items.get(id)!.mass < 4)!
    const above = { ...stone, position: { x, y: ground + 0.5, z }, awake: false }
    const { ground: _, ...before } = JSON.parse(writeWalk({ ...walk, things: [...walk.things.filter(({ id }) => id !== stone.id), above] })) as Record<string, unknown>
    const later = new Simulation(layout, DEFAULT_SETTINGS, WARM_UP, 5, readWalk(JSON.stringify(before), layout)!)
    pass(later, 2)
    expect(thing(later, stone.id).body.translation().y - ground).toBeLessThan(0.25)
  })

  it('lets boots sink in as deep as their soles are thick, and nothing else of the player', () => {
    walk(MUD, 82.5)
    const { feet } = sim.player
    const sunk = (at: Vec3): number => sim.ground.heightAt(at.x, at.z) - sim.footwork.footingAround(at)(at.x, at.z)!
    expect(sunk(feet)).toBeGreaterThan(0.02)
    expect(sunk(feet)).toBeLessThan(0.06)
    expect(Math.abs(feet.y - sim.ground.heightAt(feet.x, feet.z))).toBeLessThan(0.04)
    walk(LEAVES, 82.5)
    expect(Math.abs(sunk(sim.player.feet))).toBeLessThan(0.015)
  })

  it('is firm where somebody heaped soil on it', () => {
    const [x, z] = spotAt(81.6, MUD)
    expect(sim.footwork.sinksAt(x, z)).toBeGreaterThan(0.02)
    sim.ground.heap(x, z, 0.03)
    expect(sim.footwork.sinksAt(x, z)).toBe(0)
  })
})

describe('deep mud in frost', () => {
  beforeAll(async () => {
    ({ sim, run } = await startSession({ season: 'winter', weather: 'clear' }))
    // After the winter the snow is gone within seconds, and the ice stays for a minute: snow would hide what these tests ask about.
    sim.configure({ ...DEFAULT_SETTINGS, season: 'lateAutumn', weather: 'clear' })
    run(8)
  }, 60_000)

  it('lies bare, and the stream is still frozen', () => {
    expect(sim.environment.snowCover).toBeLessThan(0.1)
    expect(sim.ice.isFrozen).toBe(true)
  })

  it('is as hard as the ground beside it', () => {
    expect(surfaces(walk(MUD).events)).toEqual(new Set(['leaves']))
    expect(sim.footwork.sinksAt(...spotAt(82.5, MUD))).toBe(0)
  })

  it('takes prints, but no deeper ones than dry earth does', () => {
    const { marks } = walk(MUD)
    expect(marks.length).toBeGreaterThan(3)
    for (const { earth } of marks) expect(earth).toBeLessThan(0.75)
  })
})
