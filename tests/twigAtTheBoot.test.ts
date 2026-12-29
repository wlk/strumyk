import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { add, dot, length, quatFromYaw, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { Pushing } from '../src/game/systems/pushing'
import type { GameEvent, Simulation } from '../src/game/simulation'
import { STEP, type Item } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { IDLE, type MoveIntent } from '../src/player/player'
import { growForest, stoneOf, YAW } from './kickScene'
import { inFrontOfBoulder, layAhead } from './pushScene'
import { ofType } from './session'

let sim: Simulation
beforeAll(async () => { sim = await growForest() }, 60_000)

/** Metres from the feet to the middle of the rock, and from there back to what lies in front of it. */
const PLACES = { rock: 0.95, before: 0.42 } as const
/** From the feet to a stick that lies at the tips of the boots, metres. */
const TIPS = 0.5

/** Something lies across the way between the boots and the rock that the walker looks at. */
const layBetween = (rock: Item, thing: Item): { readonly rock: Vec3; readonly thing: Vec3 } => {
  layAhead(sim, rock, PLACES.rock)
  const { x, z } = rock.body.translation()
  const at = { x: x + PLACES.before, z }
  thing.body.setTranslation({ ...at, y: sim.ground.heightAt(at.x, at.z) + thing.floats[0]!.radius + 0.01 }, true)
  thing.body.setRotation(quatFromYaw(Math.PI / 2), true)
  thing.body.setLinvel(vec3(0, 0, 0), true)
  thing.body.setAngvel(vec3(0, 0, 0), true)
  const { eye, target } = { eye: sim.player.eye(), target: rock.body.worldCom() }
  const pitch = Math.atan2(target.y - eye.y, Math.hypot(target.x - eye.x, target.z - eye.z))
  look = (intent) => { sim.step({ ...IDLE, yaw: YAW, ...intent }, pitch) }
  for (let t = 0; t < 0.5; t += STEP) look({})
  sim.takeEvents()
  return { rock: rock.body.translation(), thing: thing.body.translation() }
}
let look: (intent: Partial<MoveIntent>) => void = () => undefined

const hold = (seconds: number, intent: Partial<MoveIntent> = {}): readonly GameEvent[] => {
  const pushing = sim.get(Pushing)
  pushing.press('kick')
  for (let t = 0; t < seconds; t += STEP) look(intent)
  pushing.release('kick')
  for (let t = 0; t < 0.8; t += STEP) look({})
  return sim.takeEvents()
}
const ahead = (from: Vec3, item: Item): number => dot(sub(item.body.translation(), from), aheadOf(YAW))

describe('a twig between the boots and a rock that the walker looks at', () => {
  const rock = (): Item => stoneOf(9)
  const twig = (): Item => stoneOf(0.35, 'stick')

  it('is what the boot would hit, and still the rock can be moved', () => {
    layBetween(rock(), twig())
    expect(sim.footwork.kickTarget()?.type === 'thing' && sim.footwork.kickTarget()).toMatchObject({ owner: { type: 'item', id: twig().id } })
    expect(sim.get(Pushing).looseAhead(sim.footwork.kickTarget())).toBe(rock())
  })

  it('does not keep the rock from being pushed or pulled', () => {
    expect(ahead(layBetween(rock(), twig()).rock, (hold(3), rock()))).toBeGreaterThan(0.25)
    expect(ahead(layBetween(rock(), twig()).rock, (hold(4, { forward: -1 }), rock()))).toBeLessThan(-0.3)
  })

  it('is still what a tap kicks', () => {
    const before = layBetween(rock(), twig())
    const events = hold(0.1)
    expect(ofType(events, 'strike')).not.toHaveLength(0)
    expect(length(sub(twig().body.translation(), before.thing))).toBeGreaterThan(0.2)
  })
})

it('a log at the boots is meant itself: nobody takes a rock from behind it', () => {
  const [rock, log] = [stoneOf(9), stoneOf(20, 'log')]
  const { rock: from } = layBetween(rock, log)
  expect(sim.footwork.kickTarget()).toMatchObject({ owner: { type: 'item', id: log.id } })
  expect(sim.get(Pushing).looseAhead(sim.footwork.kickTarget())).toBeNull()
  hold(2, { forward: -1 })
  expect(Math.abs(ahead(from, rock))).toBeLessThan(0.05)
})

describe.each(['stick', 'bark', 'fungus', 'moss'] as const)('a big %s at the foot of a boulder', (kind) => {
  // Whatever stayed in front of the boulder would send the next walker on through half of the forest, to look for another one.
  let putBack: () => void = () => undefined
  afterEach(() => { putBack() })

  /** Somebody stands in front of a boulder that belongs to the ground, and the thing lies between it and the tips of the boots. */
  const atBoulder = (): Item => {
    const yaw = inFrontOfBoulder(sim)
    const thing = stoneOf(99, kind)
    const home = thing.body.translation()
    putBack = () => { thing.body.setTranslation(home, true) }
    const { x, z } = add(sim.player.feet, scale(aheadOf(yaw), TIPS))
    thing.body.setTranslation({ x, y: sim.ground.heightAt(x, z) + thing.floats[0]!.radius + 0.01, z }, true)
    // It points at the boulder: across the slope it would roll away.
    thing.body.setRotation(quatFromYaw(yaw + Math.PI / 2), true)
    thing.body.setLinvel(vec3(0, 0, 0), true)
    thing.body.setAngvel(vec3(0, 0, 0), true)
    look = (intent) => { sim.step({ ...IDLE, yaw, ...intent }, -0.5) }
    for (let t = 0; t < 0.5; t += STEP) look({})
    sim.takeEvents()
    return thing
  }

  it('does not keep anybody from leaning against it', () => {
    const thing = atBoulder()
    expect(sim.footwork.kickTarget()).toMatchObject({ owner: { type: 'item', id: thing.id } })
    expect(sim.get(Pushing).isAtBoulder).toBe(true)
    expect(ofType(hold(3), 'notice').map(({ notice }) => notice)).toEqual(['wontMove'])
  })

  it('is still what a tap kicks', () => {
    atBoulder()
    expect(ofType(hold(0.1), 'strike')).not.toHaveLength(0)
  })
})
