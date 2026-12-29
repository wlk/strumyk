import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { BACKPACK } from '../src/player/backpack'
import { STROKE_SECONDS } from '../src/player/digging'
import { gearScene, type GearScene } from './gearScene'

beforeAll(loadRapier)

const STILL = vec3(0, 0, 0)
const dig = ({ gear }: GearScene): void => { gear.primaryStart(); gear.primaryEnd(STILL) }
/** Somebody with a shovel and the soil of this many scoops, who looks at ground that nobody has touched. */
const withSoil = (scoops: number): GearScene => {
  const scene = gearScene()
  scene.put(9, 'shovel', 0.8)
  scene.go(0.6)
  scene.lookAtItem(9)
  scene.go(0.05)
  scene.gear.use()
  scene.go(1.5)
  scene.player.pitch = -0.85
  for (let n = 0; n < scoops; n++) {
    scene.player.yaw = Math.PI * 0.9 - n * 0.4
    scene.go(0.2)
    dig(scene)
    scene.go(1.9)
  }
  scene.player.yaw = 0
  scene.go(1.2)
  return scene
}
const totalOf = ({ gear, ground }: GearScene): number => gear.backpack.soil + ground.volumeChange()
/** The soil in the ground after every step, compared with how much was there before. */
const heapFor = (scene: GearScene, seconds: number, each: (time: number) => void = () => {}): readonly number[] => {
  const before = scene.ground.volumeChange()
  const all: number[] = []
  for (let time = STEP; time < seconds; time += STEP) {
    scene.go(STEP)
    all.push(scene.ground.volumeChange() - before)
    each(time)
  }
  return all
}

describe('soil that slides off the blade', () => {
  it('falls for a moment, and then the heap grows little by little instead of being there at once', () => {
    const scene = withSoil(2)
    const { gear, ground, events } = scene
    const [total, spot] = [totalOf(scene), gear.digSpot()!]
    gear.secondary()
    let slides = Infinity
    let full = false
    const volumes = heapFor(scene, 2.4, (time) => {
      full ||= gear.hands.soilOnBlade > 0.99
      if (full && gear.hands.soilOnBlade < 0.95) slides = Math.min(slides, time)
      // At every moment all soil is somewhere.
      expect(totalOf(scene)).toBeCloseTo(total, 5)
    })
    const all = volumes.at(-1)!
    expect(all).toBeGreaterThan(0.025)
    const [begins, ends] = [volumes.findIndex((v) => v > all * 0.01) * STEP, volumes.findIndex((v) => v > all * 0.99) * STEP]
    expect(begins - slides).toBeGreaterThan(0.08)
    expect(begins - slides).toBeLessThan(0.3)
    expect(ends - begins).toBeGreaterThan(0.12)
    expect(ends - begins).toBeLessThan(0.35)
    const steps = volumes.map((v, n) => v - (volumes[n - 1] ?? 0))
    expect(Math.max(...steps)).toBeLessThan(all * 0.35)
    expect(ground.changeAt(spot.x, spot.z)).toBeGreaterThan(0.06)
    expect(events.filter((event) => event.type === 'soil' && event.action === 'heap')).toHaveLength(1)
  })

  it('tells once how much it was', () => {
    const scene = withSoil(2)
    scene.gear.secondary()
    const volumes = heapFor(scene, 2.4)
    const told = scene.events.flatMap((event) => (event.type === 'soil' && event.action === 'heap' ? [event.volume] : []))
    expect(told).toHaveLength(1)
    expect(told[0]).toBeCloseTo(volumes.at(-1)!, 3)
  })

  it('lands although the shovel is dropped behind it, but stays in the bag as long as it lies on the blade', () => {
    for (const isSliding of [false, true]) {
      const scene = withSoil(1)
      const { gear } = scene
      const total = totalOf(scene)
      gear.secondary()
      let isFull = false
      for (let n = 0; n < 200; n++) {
        scene.go(STEP)
        const { soilOnBlade } = gear.hands
        isFull ||= soilOnBlade > 0.9
        if (isFull && (!isSliding || soilOnBlade < 0.3)) break
      }
      expect(isFull).toBe(true)
      gear.putDown()
      const volumes = heapFor(scene, 1.5)
      if (isSliding) expect(volumes.at(-1)!).toBeGreaterThan(0.02)
      else expect(volumes.at(-1)!).toBeCloseTo(0, 6)
      expect(totalOf(scene)).toBeCloseTo(total, 5)
    }
  })

  it('is only what was in the bag, and so much of it lies on the blade', () => {
    const scene = withSoil(1)
    const { gear } = scene
    const full = gear.backpack.soil
    const mostOnBlade = (): number => {
      let most = 0
      gear.secondary()
      heapFor(scene, 2.4, () => { most = Math.max(most, gear.hands.soilOnBlade) })
      return most
    }
    const first = mostOnBlade()
    expect(first).toBeGreaterThan(0.85)
    expect(gear.backpack.soil).toBeLessThan(full * 0.1)
    if (gear.hasSoil) expect(mostOnBlade()).toBeLessThan(0.2)
    expect(gear.hasSoil).toBe(false)
  })
})

describe('soil on its way into the bag', () => {
  it('is what the blade took out of the ground', () => {
    const scene = withSoil(0)
    const { gear, ground } = scene
    const spot = gear.digSpot()!
    const loads: number[] = []
    // The deeper the hole, the harder the ground: at last nothing comes out any more.
    for (let n = 0; n < 9; n++) {
      const before = ground.volumeChange()
      dig(scene)
      let most = 0
      heapFor(scene, 2, () => { most = Math.max(most, gear.hands.soilOnBlade) })
      const scooped = before - ground.volumeChange()
      if (scooped > 0) loads.push(most / scooped)
    }
    expect(ground.changeAt(spot.x, spot.z)).toBeLessThan(-0.3)
    for (const load of loads) expect(load).toBeGreaterThan(Math.max(...loads) * 0.75)
  })

  it('never gets lost, not even when the bag is nearly full', () => {
    const scene = withSoil(0)
    const { gear, player } = scene
    gear.primaryStart()
    for (let n = 0; n < 16; n++) {
      player.yaw = n * 0.8
      scene.go(1.3)
    }
    gear.primaryEnd(STILL)
    scene.go(1)
    expect(scene.events.some((event) => event.type === 'notice' && event.notice === 'soilFull')).toBe(true)
    expect(gear.backpack.soil).toBeLessThanOrEqual(BACKPACK.maxSoil)
    expect(gear.backpack.soil).toBeGreaterThan(BACKPACK.maxSoil * 0.75)
    expect(totalOf(scene)).toBeCloseTo(0, 5)
  })

  it('fills it as fast as it always has: a scoop for each stroke', () => {
    const scene = withSoil(0)
    const { gear } = scene
    gear.primaryStart()
    scene.go(1.2)
    const before = gear.backpack.soil
    scene.go(STROKE_SECONDS * 3)
    const perSecond = (gear.backpack.soil - before) / (STROKE_SECONDS * 3)
    gear.primaryEnd(STILL)
    expect(perSecond).toBeGreaterThan(0.026)
    expect(perSecond).toBeLessThan(0.036)
  })
})
