import { describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { createRandom } from '../src/core/random'
import { fall, spatter, type Drop, type FloorAt, type Plunge } from '../src/sim/spatter'

/** A pond without banks: whatever flies up comes down on the water. */
const POND: FloorAt = () => ({ height: 0, water: true })
/** A stream one metre wide between flat banks that lie a hand above the water. */
const STREAM: FloorAt = (_x, z) => (Math.abs(z) < 0.5 ? { height: 0, water: true } : { height: 0.1, water: false })

const plunge = (patch: Partial<Plunge> = {}): Plunge => ({ position: vec3(0, 0, 0), velocity: vec3(0, -5, 0), size: 0.08, depth: 0.3, ...patch })
const splash = (patch: Partial<Plunge> = {}, floorAt = POND, seed = 5): readonly Drop[] =>
  spatter(plunge(patch), createRandom(seed)).map((launch) => fall(launch, floorAt))
const reach = ({ landing }: Drop): number => Math.hypot(landing.x, landing.z)
const furthest = (drops: readonly Drop[]): number => Math.max(...drops.map(reach))
/** How high a drop gets above the place where it started, without the air. */
const rise = ({ vy }: Drop): number => (vy * vy) / (2 * 9.8)
const highest = (drops: readonly Drop[]): number => Math.max(...drops.map(rise))
const volume = (drops: readonly Drop[]): number => drops.reduce((sum, { radius }) => sum + radius ** 3, 0)

describe('what a splash throws into the air', () => {
  it('drops that leave the water around the thing, fly up and outward, and all come down again', () => {
    const drops = splash()
    expect(drops.length).toBeGreaterThan(30)
    for (const drop of drops) {
      expect(Math.hypot(drop.x, drop.z)).toBeLessThan(0.12)
      expect(drop.vy).toBeGreaterThan(0)
      expect(drop.radius).toBeGreaterThan(0.001)
      expect(drop.radius).toBeLessThan(0.02)
      expect(drop.flight).toBeGreaterThan(0)
      expect(drop.flight).toBeLessThan(2.5)
      expect(drop.landing.y).toBe(0)
      expect(drop.inWater).toBe(true)
    }
    // A crown of water, not a fountain in one direction and not a fog that never lands.
    const sides = [0, 1, 2, 3].map((quarter) => drops.filter(({ vx, vz }) => Math.floor(((Math.atan2(vz, vx) + Math.PI) / (Math.PI / 2)) % 4) === quarter).length)
    for (const side of sides) expect(side).toBeGreaterThan(drops.length / 10)
    expect(furthest(drops)).toBeGreaterThan(0.5)
    expect(furthest(drops)).toBeLessThan(3)
  })

  it('more and further from a heavy rock than from a pebble', () => {
    const [pebble, rock, boulder] = [0.03, 0.08, 0.17].map((size) => splash({ size }))
    expect(rock.length).toBeGreaterThan(pebble!.length * 1.5)
    expect(boulder!.length).toBeGreaterThan(rock!.length)
    expect(volume(boulder!)).toBeGreaterThan(volume(rock!) * 1.5)
    expect(furthest(boulder!)).toBeGreaterThan(furthest(pebble!) * 1.5)
  })

  it('higher from a fast fall than from a slow one, and almost nothing from a thing that is let down gently', () => {
    const [gentle, dropped, hurled] = [1, 4.4, 9].map((speed) => splash({ velocity: vec3(0, -speed, 0) }))
    expect(highest(hurled!)).toBeGreaterThan(highest(dropped!) * 1.5)
    expect(highest(dropped!)).toBeGreaterThan(0.25)
    expect(highest(dropped!)).toBeLessThan(1.5)
    expect(highest(gentle!)).toBeLessThan(0.15)
    expect(gentle!.length).toBeLessThan(dropped!.length / 2)
  })

  it('a jet from the middle a moment later, as the hollow behind the thing closes', () => {
    const late = (drops: readonly Drop[]) => drops.filter(({ delay }) => delay > 0.1)
    const jet = late(splash())
    expect(jet.length).toBeGreaterThan(3)
    for (const { x, z, vx, vy, vz } of jet) {
      expect(Math.hypot(x, z)).toBeLessThan(0.05)
      expect(vy).toBeGreaterThan(Math.hypot(vx, vz) * 2.5)
    }
    // The highest water of the whole splash.
    expect(highest(jet)).toBeGreaterThanOrEqual(highest(splash()) - 1e-9)
    // No hollow where the thing is as high as the water is deep.
    expect(late(splash({ depth: 0.03 }))).toHaveLength(0)
  })

  it('flat and wide where the water is shallow, and hardly anything from a film of water', () => {
    const steepness = (drops: readonly Drop[]) => drops.reduce((sum, { vx, vy, vz }) => sum + Math.atan2(vy, Math.hypot(vx, vz)), 0) / drops.length
    const [deep, shallow, film] = [0.4, 0.025, 0.006].map((depth) => splash({ depth }))
    expect(steepness(shallow!)).toBeLessThan(steepness(deep!) - 0.3)
    expect(film!.length).toBeLessThan(deep!.length / 5)
  })

  it('ahead of a thing that was thrown flat across the water', () => {
    const drops = splash({ velocity: vec3(6, -2, 0) })
    const ahead = drops.filter(({ landing }) => landing.x > 0.05).length
    const behind = drops.filter(({ landing }) => landing.x < -0.05).length
    expect(ahead).toBeGreaterThan(behind * 1.5)
    const far = (side: 1 | -1) => Math.max(...drops.map(({ landing }) => landing.x * side))
    expect(far(1)).toBeGreaterThan(far(-1) * 1.3)
  })

  it('the same drops for the same splash, others for the next one', () => {
    expect(splash({}, POND, 5)).toEqual(splash({}, POND, 5))
    expect(splash({}, POND, 6)).not.toEqual(splash({}, POND, 5))
  })
})

describe('where the drops come down', () => {
  it('on the banks as well as in the stream, and on the bank they stop at its height', () => {
    const drops = splash({ size: 0.12, velocity: vec3(0, -6, 0) }, STREAM)
    const [wet, dry] = [drops.filter(({ inWater }) => inWater), drops.filter(({ inWater }) => !inWater)]
    expect(wet.length).toBeGreaterThan(5)
    expect(dry.length).toBeGreaterThan(5)
    for (const { landing } of wet) expect(Math.abs(landing.z)).toBeLessThan(0.5)
    for (const { landing } of dry) {
      expect(Math.abs(landing.z)).toBeGreaterThanOrEqual(0.5)
      expect(landing.y).toBe(0.1)
    }
  })

  it('at the foot of a wall that is in their way, not behind it', () => {
    const wall: FloorAt = (x) => (x > 0.4 ? { height: 3, water: false } : { height: 0, water: true })
    const drops = splash({ size: 0.15, velocity: vec3(0, -7, 0) }, wall)
    const stopped = drops.filter(({ inWater }) => !inWater)
    expect(stopped.length).toBeGreaterThan(5)
    // One step of the flight is the most that a drop can be inside the wall.
    for (const { landing } of stopped) expect(landing.x).toBeLessThan(0.4 + 0.12)
  })

  it('a drop that never meets the ground is given up, and leaves no mark', () => {
    const [launch] = spatter(plunge(), createRandom(1))
    const lost = fall(launch!, () => ({ height: -1e6, water: false }))
    expect(lost.inWater).toBe(true)
    expect(Number.isFinite(lost.flight)).toBe(true)
  })
})
