import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Gear, type GearEvent } from '../src/game/gear'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { normalize, vec3 } from '../src/core/math'
import { countOf } from '../src/player/backpack'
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

const lookDown = (dx = 1.1) => {
  const eye = vec3(at.x, ground.heightAt(at.x, at.z) + 1.64, at.z)
  const l = Math.hypot(dx, 1.5)
  return { eye, direction: vec3(dx / l, -1.5 / l, 0) }
}
const run = (seconds: number, view = lookDown()) => {
  for (let t = 0; t < seconds; t += STEP) { gear.step(view, STEP); world.step() }
}
const put = (id: number, kind: 'rock' | 'stick' | 'branch' | 'shovel', dx = 1.1) =>
  world.addItem({ id, kind, variant: 0, scale: kind === 'rock' ? 0.8 : 1 }, vec3(at.x + dx, ground.heightAt(at.x + dx, at.z) + 0.15, at.z), LEVEL)

beforeEach(() => {
  world = new PhysicsWorld()
  ground = new Ground({ minX: 50, maxX: 66 })
  addEditableGround(world, ground)
  events = []
  gear = new Gear(world, ground, () => null, (event) => events.push(event))
})

describe('collecting', () => {
  it('first thing goes into the hand, the next ones into the backpack', () => {
    put(1, 'rock')
    run(0.6)
    gear.use()
    expect(gear.hands.item?.id).toBe(1)
    put(2, 'stick')
    run(0.6)
    gear.use()
    expect(gear.hands.item?.id).toBe(1)
    expect(countOf(gear.backpack, 'stick')).toBe(1)
    // The left hand still has to bring it there.
    run(1.6)
    expect(world.items.get(2)!.body.isEnabled()).toBe(false)
  })

  it('R puts the thing in the hand away and a slot key takes it out again', () => {
    put(1, 'rock')
    run(0.6)
    gear.use()
    gear.stowHeld()
    expect(gear.hands.state.mode).toBe('empty')
    expect(countOf(gear.backpack, 'rock')).toBe(1)
    gear.selectSlot(0)
    expect(gear.hands.item?.id).toBe(1)
    expect(countOf(gear.backpack, 'rock')).toBe(0)
    expect(world.items.get(1)!.body.isEnabled()).toBe(true)
  })

  it('switching slots swaps what is in the hand', () => {
    put(1, 'rock')
    run(0.6)
    gear.use()
    gear.stowHeld()
    put(2, 'stick')
    run(0.6)
    gear.use()
    gear.stowHeld()
    gear.selectSlot(0)
    gear.selectSlot(1)
    expect(gear.hands.item?.kind).toBe('stick')
    expect(countOf(gear.backpack, 'rock')).toBe(1)
    gear.selectSlot(5)
    expect(gear.hands.item?.kind).toBe('stick')
  })

  it('a branch is too long for the backpack', () => {
    put(1, 'rock')
    run(0.6)
    gear.use()
    put(3, 'branch')
    // Until the player stands upright again and looks from above.
    run(1.6)
    gear.use()
    expect(events).toContainEqual({ type: 'notice', notice: 'tooLong' })
    expect(gear.hands.item?.id).toBe(1)
  })

  it('a branch comes along only while the action key is held', () => {
    put(3, 'branch')
    run(0.8)
    gear.use()
    run(0.5)
    expect(gear.hands.state).toMatchObject({ mode: 'dragging', itemId: 3 })
    gear.useEnd()
    expect(gear.hands.state.mode).toBe('empty')
    gear.use()
    expect(gear.hands.state).toMatchObject({ mode: 'dragging', itemId: 3 })
  })

  it('a branch is let go when the keys are lost, for example behind a menu', () => {
    put(3, 'branch')
    run(0.8)
    gear.use()
    gear.cancel()
    expect(gear.hands.state.mode).toBe('empty')
  })

  it('what can be carried stays in the hand when the action key is let go', () => {
    put(1, 'rock')
    run(0.6)
    gear.use()
    gear.useEnd()
    run(0.3)
    expect(gear.hands.item?.id).toBe(1)
  })

  it('things from the backpack can be laid down while the hand is busy', () => {
    put(1, 'rock')
    run(0.6)
    gear.use()
    put(2, 'stick')
    run(0.6)
    gear.use()
    gear.dropFrom(0)
    run(1)
    const stick = world.items.get(2)!.body
    expect(gear.hands.item?.id).toBe(1)
    expect(countOf(gear.backpack, 'stick')).toBe(0)
    expect(stick.isEnabled()).toBe(true)
    expect(stick.translation().y - ground.heightAt(stick.translation().x, stick.translation().z)).toBeLessThan(0.2)
    gear.dropFrom(3)
  })

  it('after a throw the next one from the same stack is ready', () => {
    for (const id of [1, 2, 3]) {
      put(id, 'rock')
      run(1)
      gear.use()
      gear.stowHeld()
      run(1.8)
    }
    gear.selectSlot(0)
    const first = gear.hands.item!.id
    run(1)
    gear.primaryStart()
    run(0.3)
    gear.primaryEnd(vec3(0, 0, 0))
    expect(gear.hands.state.mode).toBe('empty')
    // The next rock is on its way: the same key must not kick in between.
    expect(gear.isEmptyHanded).toBe(false)
    run(0.6)
    expect(gear.hands.item?.kind).toBe('rock')
    expect(gear.hands.item?.id).not.toBe(first)
  })
})

describe('shovel', () => {
  const equip = () => {
    put(9, 'shovel')
    run(0.6)
    gear.use()
    expect(gear.hasShovel).toBe(true)
    run(1.4)
    expect(gear.hands.isReady).toBe(true)
  }

  it('digs a hole, fills the bag, and heaps the soil up elsewhere', () => {
    equip()
    const spot = gear.digSpot()!
    const before = ground.heightAt(spot.x, spot.z)
    gear.primaryStart()
    gear.primaryEnd(vec3(0, 0, 0))
    run(1.2)
    expect(ground.heightAt(spot.x, spot.z)).toBeLessThan(before - 0.07)
    expect(gear.backpack.soil).toBeGreaterThan(0.004)
    expect(gear.backpack.soil + ground.volumeChange()).toBeCloseTo(0, 5)
    const other = lookDown(-1)
    run(0.6, other)
    gear.secondary()
    run(1.6, other)
    expect(ground.volumeChange() + gear.backpack.soil).toBeCloseTo(0, 5)
    expect(ground.changeAt(at.x - 1, at.z)).toBeGreaterThan(0.02)
    expect(events.filter((e) => e.type === 'soil').map((e) => e.type === 'soil' && e.action)).toEqual(['dig', 'heap'])
  })

  it('needs a pause between strokes', () => {
    equip()
    gear.primaryStart()
    gear.primaryStart()
    run(0.1)
    gear.primaryStart()
    run(1.1)
    expect(events.filter((e) => e.type === 'soil')).toHaveLength(1)
  })

  it('heaps right after the running stroke when asked too early', () => {
    equip()
    gear.primaryStart()
    gear.primaryEnd(vec3(0, 0, 0))
    run(0.3)
    gear.secondary()
    run(2.4)
    expect(events.filter((e) => e.type === 'soil').map((e) => e.type === 'soil' && e.action)).toEqual(['dig', 'heap'])
  })

  it('puts soil where the player looked when they asked for it, although the crosshair moves on while the body comes up', () => {
    equip()
    gear.primaryStart()
    run(1.3)
    gear.primaryEnd(vec3(0, 0, 0))
    run(0.05)
    // They turn around quickly in the middle of a stroke, bent down as they are.
    const aside = { eye: lookDown().eye, direction: normalize(vec3(0, -0.75, -0.66)) }
    run(0.05, aside)
    const asked = gear.digSpot()!
    gear.secondary()
    run(1.5, aside)
    const heap = events.flatMap((e) => (e.type === 'soil' && e.action === 'heap' ? [e.position] : []))
    expect(heap).toHaveLength(1)
    expect(Math.hypot(heap[0]!.x - asked.x, heap[0]!.z - asked.z)).toBeLessThan(0.02)
    expect(ground.changeAt(asked.x, asked.z)).toBeGreaterThan(0.08)
  })

  it('does not put soil behind the back of somebody who has turned away', () => {
    equip()
    gear.primaryStart()
    gear.primaryEnd(vec3(0, 0, 0))
    run(0.4)
    const asked = gear.digSpot()!
    gear.secondary()
    const away = lookDown(-1)
    run(2.4, away)
    expect(ground.changeAt(asked.x, asked.z)).toBeLessThan(0)
    expect(ground.changeAt(at.x - 1, at.z)).toBeGreaterThan(0.02)
  })

  it('cancel stops digging and forgets a charged throw without letting go', () => {
    equip()
    gear.primaryStart()
    run(0.1)
    gear.cancel()
    run(3)
    expect(events.filter((e) => e.type === 'soil')).toHaveLength(1)
    gear.putDown()
    put(1, 'rock')
    run(0.6)
    gear.hands.take(1)
    gear.primaryStart()
    run(0.4)
    expect(gear.charge).toBeGreaterThan(0.3)
    gear.cancel()
    expect(gear.charge).toBe(0)
    gear.primaryEnd(vec3(0, 0, 0))
    expect(gear.hands.item?.id).toBe(1)
  })

  it('keeps digging while the button is held', () => {
    equip()
    gear.primaryStart()
    run(3)
    gear.primaryEnd(vec3(0, 0, 0))
    expect(events.filter((e) => e.type === 'soil').length).toBeGreaterThanOrEqual(3)
  })

  it('without soil there is nothing to heap, and roots stop the blade', () => {
    equip()
    gear.secondary()
    expect(events).toContainEqual({ type: 'notice', notice: 'noSoil' })
    gear = new Gear(world, ground, () => 'roots', (event) => events.push(event))
    world.items.get(9)!.body.setBodyType(0, true)
    run(0.1)
    gear.hands.take(9)
    run(0.1)
    gear.primaryStart()
    run(0.6)
    expect(events).toContainEqual({ type: 'notice', notice: 'roots' })
    expect(ground.volumeChange()).toBe(0)
  })

  it('soil that was asked for before the shovel was put down is not heaped up later', () => {
    equip()
    gear.primaryStart()
    gear.primaryEnd(vec3(0, 0, 0))
    run(1.1)
    gear.secondary()
    gear.putDown()
    run(1)
    gear.hands.take(9)
    run(1)
    expect(events.filter((e) => e.type === 'soil').map((e) => e.type === 'soil' && e.action)).toEqual(['dig'])
  })

  it('without a shovel the ground stays as it is', () => {
    run(0.2)
    gear.primaryStart()
    run(0.8)
    expect(gear.digSpot()).toBeNull()
    expect(ground.volumeChange()).toBe(0)
  })
})
