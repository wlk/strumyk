import { beforeAll, describe, expect, it } from 'vitest'
import { add, vec3 } from '../src/core/math'
import { MudWork } from '../src/game/mudWork'
import { MudBodies } from '../src/physics/mudBodies'
import { loadRapier } from '../src/physics/physicsWorld'
import { Daub } from '../src/world/daub'
import { gearScene } from './gearScene'

beforeAll(loadRapier)

/** Somebody with a shovel and some soil in front of a stick that stands in the ground. */
const scene = () => {
  const daub = new Daub()
  const all = gearScene((world, ground) => new MudWork(world, ground, daub, new MudBodies(world, daub).lumpAt, () => {}))
  const { put, go, gear, world, player, placed } = all
  put(9, 'shovel', 0.8, 0)
  go(0.6)
  all.lookAtItem(9)
  go(0.05)
  gear.use()
  go(1.5)
  expect(gear.hasShovel).toBe(true)
  // Three loads from the ground on the left.
  player.yaw = Math.PI / 2
  player.pitch = -0.9
  for (let n = 0; n < 6; n++) {
    gear.primaryStart()
    gear.primaryEnd(vec3(0, 0, 0))
    go(1.7)
  }
  const stick = put(1, 'stick', 1.2, 0)
  world.setFast(stick, true)
  stick.body.setTranslation(add(placed(1.2, 0), vec3(0, 0.4, 0)), true)
  // Sticks lie along x: this one stands.
  stick.body.setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, true)
  player.yaw = 0
  player.pitch = -0.7
  go(0.2)
  const total = (): number => gear.backpack.soil + all.ground.volumeChange() + daub.volume()
  return { ...all, stick, daub, total, high: add(placed(1.2, 0), vec3(0, 0.45, 0)) }
}

describe('soil from the shovel', () => {
  it('sticks to wood under the crosshair instead of falling to the ground, and more of it makes the lump thicker', () => {
    const { gear, daub, go, lookAt, high, events, total, ground } = scene()
    const soil = gear.backpack.soil
    expect(soil).toBeGreaterThan(0.03)
    lookAt(high)
    go(0.1)
    expect(gear.mudSpot('heap')).not.toBeNull()
    const heaped = ground.volumeChange()
    gear.secondary()
    go(1.7)
    expect(daub.count).toBe(1)
    const [first] = [...daub.all]
    expect(Math.hypot(first!.at.x - high.x, first!.at.y - high.y, first!.at.z - high.z)).toBeLessThan(0.15)
    expect(first!.volume).toBeGreaterThan(0.01)
    expect(gear.backpack.soil).toBeCloseTo(soil - first!.volume, 6)
    expect(ground.volumeChange()).toBeCloseTo(heaped, 6)
    gear.secondary()
    go(1.7)
    expect(daub.volume()).toBeGreaterThan(first!.volume * 1.5)
    expect(total()).toBeCloseTo(0, 5)
    expect(events.filter((event) => event.type === 'soil').at(-1)).toMatchObject({ action: 'daub' })
  })

  it('the last bit from the bag sticks as well, and none of it gets lost on the way', () => {
    for (const rest of [0.0009, 0.0015, 0.0023, 0.004]) {
      const { gear, daub, go, lookAt, high, total } = scene()
      lookAt(high)
      go(0.1)
      Object.assign(gear, { pack: { ...gear.backpack, soil: rest } })
      const before = total()
      gear.secondary()
      go(1.7)
      expect(gear.backpack.soil, `${rest * 1000} l`).toBeCloseTo(0, 6)
      expect(daub.volume(), `${rest * 1000} l`).toBeCloseTo(rest, 6)
      expect(total(), `${rest * 1000} l`).toBeCloseTo(before, 6)
    }
  })

  it('it can be scraped off again and goes back into the bag', () => {
    const { gear, daub, go, lookAt, high, events, total } = scene()
    lookAt(high)
    go(0.1)
    gear.secondary()
    go(1.7)
    const soil = gear.backpack.soil
    lookAt([...daub.all][0]!.at)
    go(0.1)
    gear.primaryStart()
    gear.primaryEnd(vec3(0, 0, 0))
    go(1.7)
    expect(daub.count).toBe(0)
    expect(gear.backpack.soil).toBeGreaterThan(soil + 0.01)
    expect(events.filter((event) => event.type === 'soil').at(-1)).toMatchObject({ action: 'scrape' })
    expect(total()).toBeCloseTo(0, 5)
  })

  it('beside the wood it falls to the ground as ever', () => {
    const { gear, daub, go, player, total } = scene()
    player.yaw = -0.6
    go(0.1)
    expect(gear.mudSpot('heap')).toBeNull()
    gear.secondary()
    go(1.7)
    expect(daub.count).toBe(0)
    expect(total()).toBeCloseTo(0, 5)
  })
})
