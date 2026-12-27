import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { normalize, sub, vec3 } from '../src/core/math'
import { Gear, type GearEvent } from '../src/game/gear'
import { branchOnRay } from '../src/world/branches'
import { createLayout } from '../src/world/layout'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { Ground } from '../src/world/ground'
import { zAt } from '../src/world/stream'
import { addEditableGround } from './streamScene'

beforeAll(loadRapier)

const LEVEL = { x: 0, y: 0, z: 0, w: 1 }
const at = { x: 58, z: zAt(58, -5) }
let world: PhysicsWorld
let ground: Ground
let gear: Gear
let events: GearEvent[]
const eye = () => vec3(at.x, ground.heightAt(at.x, at.z) + 1.64, at.z)
const run = (seconds: number, direction = vec3(1, 0, 0)) => {
  for (let t = 0; t < seconds; t += STEP) { gear.step({ eye: eye(), direction }, STEP); world.step() }
}
const holding = (kind: 'rock' | 'stick' | 'bark' | 'fungus' | 'moss', scale = 0.8) => {
  const item = world.addItem({ id: 1, kind, variant: 0, scale }, vec3(at.x + 0.5, eye().y - 0.5, at.z), LEVEL)
  gear.hands.take(1)
  run(0.2)
  return item
}
const tap = () => { gear.primaryStart(); run(0.08); gear.primaryEnd(vec3(0, 0, 0)) }
const strikes = () => events.filter((e) => e.type === 'strike')

beforeEach(() => {
  world = new PhysicsWorld()
  ground = new Ground({ minX: 50, maxX: 66 })
  addEditableGround(world, ground)
  events = []
  gear = new Gear(world, ground, () => null, (event) => events.push(event))
})

describe('hitting with what is in the hand', () => {
  it.each(['bark', 'fungus', 'moss'] as const)('nobody hits anything with %s: a tap does nothing, and it can still be thrown', (kind) => {
    holding(kind)
    tap()
    run(0.6)
    expect(events.filter(({ type }) => type === 'swing' || type === 'strike')).toHaveLength(0)
    expect(gear.hands.item?.id).toBe(1)
    gear.primaryStart()
    run(0.6)
    gear.primaryEnd(vec3(0, 0, 0))
    expect(gear.hands.item).toBeNull()
  })

  it.each(['rock', 'stick'] as const)('a tap swings the %s at a trunk and keeps it in the hand', (kind) => {
    holding(kind)
    world.addCapsule(vec3(at.x + 1.3, 0, at.z), vec3(at.x + 1.3, 9, at.z), 0.2, { type: 'tree', id: 5 })
    world.step()
    tap()
    expect(strikes()).toHaveLength(0)
    run(0.6)
    expect(strikes()).toHaveLength(1)
    expect(strikes()[0]).toMatchObject({ target: { type: 'tree', id: 5 } })
    expect(gear.hands.item?.id).toBe(1)
  })

  it('a second tap during a blow is not lost: one more blow follows, however often it was tapped', () => {
    holding('stick')
    run(0.6)
    world.addCapsule(vec3(at.x + 1.3, 0, at.z), vec3(at.x + 1.3, 9, at.z), 0.2, { type: 'tree', id: 5 })
    for (let i = 0; i < 3; i++) tap()
    run(2)
    expect(strikes()).toHaveLength(2)
  })

  it('holding the key still throws', () => {
    holding('rock')
    gear.primaryStart()
    run(0.5)
    gear.primaryEnd(vec3(0, 0, 0))
    run(0.6)
    expect(strikes()).toHaveLength(0)
    expect(gear.hands.item).toBeNull()
  })

  it('hits the ground, and nothing at all in the air', () => {
    holding('stick')
    tap()
    run(0.6)
    expect(strikes()).toHaveLength(0)
    gear.primaryStart()
    run(0.05, normalize(vec3(0.5, -1.5, 0)))
    gear.primaryEnd(vec3(0, 0, 0))
    run(0.6, normalize(vec3(0.5, -1.5, 0)))
    expect(strikes()[0]).toMatchObject({ target: { type: 'ground' } })
  })

  it('knocks other things away', () => {
    holding('rock')
    const other = world.addItem({ id: 2, kind: 'stick', variant: 0, scale: 1 }, vec3(at.x + 0.5, ground.heightAt(at.x + 0.5, at.z) + 0.1, at.z), LEVEL)
    run(0.6)
    const down = normalize(sub(other.body.translation(), eye()))
    gear.primaryStart()
    run(0.05, down)
    gear.primaryEnd(vec3(0, 0, 0))
    let fastest = 0
    for (let i = 0; i < 30; i++) { run(STEP / 2, down); fastest = Math.max(fastest, Math.hypot(other.body.linvel().x, other.body.linvel().y, other.body.linvel().z)) }
    expect(strikes()[0]).toMatchObject({ target: { type: 'item', id: 2 } })
    expect(fastest).toBeGreaterThan(0.5)
  })
})

describe('branches of living trees', () => {
  it('are found where they grow, and not behind the player', () => {
    const { trees } = createLayout()
    const hazel = trees.filter((t) => t.x > 0 && t.x < 80).find((t) => {
      const from = vec3(t.x - 1.6, t.y + 1.6, t.z)
      return branchOnRay([t], from, normalize(vec3(1.2, 0.35, 0)), 2.4) !== null
    })
    expect(hazel).toBeDefined()
    const from = vec3(hazel!.x - 1.6, hazel!.y + 1.6, hazel!.z)
    const hit = branchOnRay(trees, from, normalize(vec3(1.2, 0.35, 0)), 2.4)!
    expect(hit.distance).toBeLessThanOrEqual(2.4)
    expect(Math.hypot(hit.point.x - from.x, hit.point.y - from.y, hit.point.z - from.z)).toBeLessThan(2.6)
    expect(branchOnRay([hazel!], from, vec3(-1, 0, 0), 2.4)).toBeNull()
  })
})
