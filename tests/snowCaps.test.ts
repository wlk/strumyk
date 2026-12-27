import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { length, quatFromUp, rotate, sub, vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP, type Item } from '../src/physics/physicsWorld'
import { Hands } from '../src/player/hands'
import { nextCap, SnowCaps, type SnowCap, type SnowWeather } from '../src/sim/snowCaps'

const LEVEL = { x: 0, y: 0, z: 0, w: 1 }
const UPSIDE_DOWN = { x: 1, y: 0, z: 0, w: 0 }
const UP = vec3(0, 1, 0)
const COLD: SnowWeather = { cover: 0.9, rise: 0, snowRate: 0 }
const lying = { rotation: LEVEL, resting: true, submerged: 0, sheltered: false }
const full: SnowCap = { amount: 0.9, up: UP }

const after = (cap: SnowCap, seconds: number, state: Partial<typeof lying>, weather: Partial<SnowWeather> = {}): SnowCap => {
  let now = cap
  for (let t = 0; t < seconds; t += 0.1) now = nextCap(now, { ...lying, ...state }, { ...COLD, ...weather }, 0.1)
  return now
}

describe('snow on a thing', () => {
  it('stays when the thing is picked up, carried and turned', () => {
    expect(after(full, 60, { resting: false, rotation: UPSIDE_DOWN })).toEqual(full)
  })

  it('stays on the side it fell on when the thing comes to rest upside down', () => {
    expect(after(full, 60, { rotation: UPSIDE_DOWN })).toEqual(full)
  })

  it('is washed off under water, and nothing new settles there', () => {
    expect(after(full, 3, { submerged: 1, resting: false }).amount).toBeLessThan(0.05)
    expect(after({ amount: 0, up: UP }, 30, { submerged: 1 }, { snowRate: 1 }).amount).toBe(0)
  })

  it('melts together with the snow on the ground, also in the hand', () => {
    expect(after(full, 0.1, { resting: false }, { cover: 0.2 }).amount).toBeCloseTo(0.2)
    expect(after(full, 0.1, {}, { cover: 0 }).amount).toBe(0)
  })

  it('comes back on things that lie in falling snow, on the side that is up now', () => {
    const cap = after({ amount: 0, up: UP }, 20, { rotation: UPSIDE_DOWN }, { snowRate: 1 })
    expect(cap.amount).toBeGreaterThan(0.3)
    expect(cap.up.y).toBeCloseTo(-1)
    expect(after(full, 120, { rotation: UPSIDE_DOWN }, { snowRate: 1 }).up.y).toBeLessThan(-0.9)
    expect(after({ amount: 0, up: UP }, 20, { resting: false }, { snowRate: 1 }).amount).toBe(0)
  })

  it('stays under a roof, but nothing new falls there', () => {
    expect(after(full, 60, { sheltered: true }, { snowRate: 1 })).toEqual(full)
    expect(after({ amount: 0, up: UP }, 60, { sheltered: true }, { snowRate: 1, rise: 0.1 }).amount).toBe(0)
  })

  it('appears on lying things as fast as on the ground when winter comes', () => {
    expect(nextCap({ amount: 0, up: UP }, lying, { cover: 0.5, rise: 0.5, snowRate: 0 }, 0.1).amount).toBeCloseTo(0.5)
  })
})

describe('snow in the world', () => {
  beforeAll(loadRapier)
  let world: PhysicsWorld
  let caps: SnowCaps
  let roof = false
  const env = { snowCover: 0.9, snowRate: 0 }
  const view = { eye: vec3(0, 1.6, 1), direction: vec3(0, 0, -1) }
  const run = (seconds: number, submerged: ReadonlyMap<number, number> = new Map(), hands?: Hands) => {
    for (let t = 0; t < seconds; t += STEP) {
      hands?.step(view, STEP)
      world.step()
      caps.update(world.items.values(), submerged, env, STEP, () => roof)
    }
  }
  const put = (kind: 'rock' | 'stick', rotation = LEVEL, scale = 1): Item => world.addItem({ id: 1, kind, variant: 0, scale }, vec3(0, 0.3, 0), rotation)

  beforeEach(() => {
    world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -8, maxX: 8, minZ: -8, maxZ: 8 }, 0.5)
    caps = new SnowCaps()
    roof = false
  })

  it('does not reach things that lie under a roof', () => {
    roof = true
    put('rock')
    run(6)
    expect(caps.of(1)?.amount).toBe(0)
  })

  it('a rock keeps its snow and the way it lies when somebody takes it', () => {
    // Lying askew, not on the side it was made on.
    const rock = put('rock', quatFromUp(vec3(0.6, 0.64, 0.48)))
    run(4)
    expect(rock.body.isSleeping()).toBe(true)
    const [lain, before] = [rock.body.rotation(), caps.of(1)!]
    expect(before.amount).toBeCloseTo(0.9)
    expect(rotate(lain, before.up).y).toBeCloseTo(1)
    const hands = new Hands(world)
    hands.take(1)
    run(2, new Map(), hands)
    expect(caps.of(1)).toEqual(before)
    // The snowy side still looks up.
    expect(rotate(rock.body.rotation(), before.up).y).toBeGreaterThan(0.99)
    expect(length(sub(rotate(rock.body.rotation(), vec3(1, 0, 0)), rotate(lain, vec3(1, 0, 0))))).toBeLessThan(0.02)
  })

  it('a rock that went into the backpack in the middle of a blow is not tilted when it comes out', () => {
    const rock = put('rock', LEVEL, 0.6)
    run(4)
    const { up } = caps.of(1)!
    const hands = new Hands(world)
    hands.take(1)
    run(1.5, new Map(), hands)
    hands.startSwing()
    run(0.18, new Map(), hands)
    expect(rotate(rock.body.rotation(), up).y).toBeLessThan(0.95)
    hands.putAway()
    world.setStored(rock, false)
    hands.take(1)
    run(0.6, new Map(), hands)
    expect(rotate(rock.body.rotation(), up).y).toBeGreaterThan(0.99)
  })

  it('a stick is held with its snowy side up as far as it can be', () => {
    const stick = put('stick')
    run(5)
    const { up } = caps.of(1)!
    const hands = new Hands(world)
    hands.take(1)
    run(1.5, new Map(), hands)
    // The higher one end points, the less it can be: it is as good as it gets for a stick in this direction.
    const best = Math.sqrt(1 - rotate(stick.body.rotation(), vec3(1, 0, 0)).y ** 2)
    expect(best).toBeGreaterThan(0.4)
    expect(rotate(stick.body.rotation(), up).y).toBeGreaterThan(best * 0.9)
  })

  it('things that float from the start have none, although they never come to rest', () => {
    put('stick').body.setLinvel(vec3(0, 3, 0), true)
    run(0.3, new Map([[1, 0.8]]))
    expect(caps.of(1)).toMatchObject({ amount: 0 })
  })

  it('things in the backpack keep theirs, things in the stream lose it', () => {
    const rock = put('rock')
    run(3)
    world.setStored(rock, true)
    run(2, new Map([[1, 1]]))
    expect(caps.of(1)!.amount).toBeCloseTo(0.9)
    world.setStored(rock, false)
    rock.body.wakeUp()
    run(3, new Map([[1, 1]]))
    expect(caps.of(1)!.amount).toBeLessThan(0.05)
  })
})
