import { beforeAll, describe, expect, it } from 'vitest'
import { length, vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { gearScene, palmsTo, type GearScene } from './gearScene'

beforeAll(loadRapier)

const STILL = vec3(0, 0, 0)
const pickUp = (scene: GearScene, id: number): void => {
  scene.lookAtItem(id)
  scene.go(0.1)
  scene.gear.use()
  scene.go(2.2)
  expect([scene.gear.hands.item?.id, scene.gear.hands.isReady]).toEqual([id, true])
}
/** Holds a stone of this size, and looks at a stick. */
const besideStick = (size: number, scene = gearScene()): GearScene => {
  scene.put(1, 'rock', 0.95, 0.1, size)
  scene.put(2, 'stick', 0.7, -0.6)
  scene.go(1.2)
  pickUp(scene, 1)
  scene.lookAtItem(2)
  scene.go(0.2)
  expect(scene.gear.aim()).toMatchObject({ type: 'item', id: 2 })
  return scene
}
const [HEAVY, MIDDLING] = [1.35, 0.95]

describe('a stone that takes both hands', () => {
  it('keeps them if it is really heavy: whoever wants to pack something has to put it down first', () => {
    const scene = besideStick(HEAVY)
    const [stone, stick] = [1, 2].map((id) => scene.world.items.get(id)!) as [ReturnType<GearScene['put']>, ReturnType<GearScene['put']>]
    expect(stone.mass).toBeGreaterThan(18)
    expect(scene.gear.canCollect).toBe(false)
    scene.gear.use()
    scene.go(2, (moment) => { for (const far of palmsTo(stone, moment)) expect(far).toBeLessThan(0.1) })
    expect(scene.events).toContainEqual({ type: 'notice', notice: 'bothHands' })
    expect(scene.gear.backpack.slots.every((slot) => slot === null)).toBe(true)
    expect(stick.body.isEnabled()).toBe(true)
  })

  it('rests on one arm for the moment that the other hand needs, and is not thrown with that arm alone', () => {
    const scene = besideStick(MIDDLING)
    const { gear, world } = scene
    const stone = world.items.get(1)!
    expect(stone.mass).toBeGreaterThan(6)
    expect(stone.mass).toBeLessThan(15)
    expect(gear.canCollect).toBe(true)
    gear.use()
    scene.go(0.3)
    gear.primaryStart()
    scene.go(0.4)
    gear.primaryEnd(STILL)
    let [flies, packed] = [0, 0]
    for (let t = STEP; t < 3 && !flies; t += STEP) {
      scene.step()
      if (!packed && !gear.hands.work.stowing.left) packed = t
      if (stone.body.isDynamic()) flies = t
    }
    expect(packed).toBeGreaterThan(0.2)
    expect(flies).toBeGreaterThan(packed)
    expect(length(stone.body.linvel())).toBeGreaterThan(1)
    expect(gear.backpack.slots[0]).toMatchObject({ kind: 'stick' })
  })

  it('is followed by the next one from the backpack, however long the throw had to wait', () => {
    const scene = gearScene()
    scene.put(3, 'rock', 0.9, 0, 0.9)
    scene.go(1)
    pickUp(scene, 3)
    scene.gear.stowHeld()
    besideStick(MIDDLING, scene)
    const { gear, world } = scene
    gear.stowHeld()
    gear.selectSlot(0)
    scene.go(1)
    gear.use()
    gear.primaryStart()
    scene.go(0.25)
    gear.primaryEnd(STILL)
    scene.go(0.4)
    expect(gear.hands.isThrowing).toBe(true)
    scene.go(2.5)
    expect(world.items.get(1)!.body.isDynamic()).toBe(true)
    expect([gear.hands.item?.id, gear.hands.isReady]).toEqual([3, true])
  })
})
