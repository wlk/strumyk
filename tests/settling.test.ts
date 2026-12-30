import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { distance, quatFromYaw, vec3, type Vec3 } from '../src/core/math'
import { readWalk, writeWalk } from '../src/game/savedWalk'
import { Simulation } from '../src/game/simulation'
import { Adrift } from '../src/game/systems/adrift'
import { applyWater, type WaterField } from '../src/physics/buoyancy'
import { loadRapier, NEARBY, PhysicsWorld, STEP, type Item } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { createLayout } from '../src/world/layout'
import { zAt } from '../src/world/stream'
import { LEVEL } from './streamScene'

const layout = createLayout()
let sim: Simulation
/** Logs around the player when the walk begins. */
let first: ReturnType<typeof places>

const steps = (count: number, each: () => void = () => undefined) => {
  for (let n = 0; n < count; n++) {
    each()
    sim.step(IDLE, 0)
    sim.takeEvents()
    sim.takeDeeds()
  }
}
const run = (seconds: number, each?: () => void) => steps(Math.ceil(seconds / STEP), each)
const isAwake = ({ body }: Item) => body.isEnabled() && body.isDynamic() && !body.isSleeping()
const isHeavy = ({ kind }: Item) => kind === 'rock' || kind === 'log'
const places = (items: readonly Item[]) => items.map(({ id, body }) => ({ id, at: body.translation(), turn: body.rotation() }))

beforeAll(async () => {
  await loadRapier()
  sim = new Simulation(layout, DEFAULT_SETTINGS, undefined, 0)
  first = places([...sim.physics.nearby].filter(({ kind, body }) => kind === 'log' && distance(body.translation(), sim.player.feet) < 14))
  // What lies on the slope of the mountain rolls for the first quarter of a minute.
  run(16)
}, 60_000)

describe('things on the rough ground of the forest', () => {
  // It is chance whether a log that leans on a trunk holds. Another order of the solid things in the forest can already change it: see `createLayout`.
  it('lie still where the walk begins: no log slides through the first picture', () => {
    expect(first.length).toBeGreaterThan(3)
    const left = first.filter(({ id, at }) => distance(at, sim.physics.items.get(id)!.body.translation()) > 0.6)
    expect(left.map(({ id }) => id)).toEqual([])
  })

  it('fall asleep: hardly any of them trembles for ever', () => {
    const heavy = [...sim.physics.nearby].filter(isHeavy)
    expect(heavy.length).toBeGreaterThan(80)
    // A stone or two lean on wood that the water moves.
    expect(heavy.filter(isAwake).map(({ id, kind }) => `${kind} ${id}`).length).toBeLessThan(3)
  })

  it('go on drifting in the stream, also where it is slow', () => {
    const afloat = [...sim.physics.nearby].filter(({ id }) => sim.get(Adrift).isAfloat(id))
    const before = new Map(places(afloat).map(({ id, at }) => [id, at]))
    run(4)
    const drifting = afloat.filter(({ id, body }) => distance(body.translation(), before.get(id)!) > 0.03 && sim.get(Adrift).isAfloat(id))
    expect(drifting.length).toBeGreaterThan(0)
    for (const item of drifting) expect(isAwake(item), `${item.kind} ${item.id}`).toBe(true)
  })

  it('go on creeping when something moves them slowly', () => {
    const { x, z } = sim.player.feet
    const stone = [...sim.physics.nearby].filter(({ kind, mass, body }) => kind === 'rock' && mass < 6 && body.isEnabled())
      .sort((a, b) => Math.hypot(a.body.translation().x - x, a.body.translation().z - z) - Math.hypot(b.body.translation().x - x, b.body.translation().z - z))[0]!
    const from = stone.body.translation()
    let slept = 0
    run(5, () => {
      if (stone.body.isSleeping()) slept++
      const { x, y, z } = stone.body.translation()
      stone.body.setTranslation(vec3(x + 0.03 * STEP, y, z), true)
    })
    expect(stone.body.translation().x - from.x).toBeGreaterThan(0.08)
    expect(slept).toBeLessThanOrEqual(1)
  })

  it('lie exactly as they lay when the player comes back', () => {
    const { feet } = sim.player
    run(3)
    const asleep = [...sim.physics.nearby].filter((item) => item.body.isEnabled() && item.body.isSleeping())
    const before = places(asleep)
    expect(before.length).toBeGreaterThan(150)
    sim.teleport(feet.x + 250, zAt(feet.x + 250, 4))
    run(0.5)
    sim.teleport(feet.x, feet.z)
    run(0.5)
    const moved = places(asleep).filter(({ at, turn }, n) => JSON.stringify([at, turn]) !== JSON.stringify([before[n]!.at, before[n]!.turn]))
    // The player lands on the ground there, and wood at the edge of the water floats up now and then.
    expect(moved.length).toBeLessThan(6)
  })
})

describe('wood that is stuck in the water', () => {
  /** A stick that lies across a wide pool, and two stones that stand in its way. */
  const pool = (stonesAt: number) => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, 0.5)
    const stick = world.addItem({ id: 1, kind: 'stick', variant: 0, scale: 1 }, vec3(0, 0.12, 0), quatFromYaw(Math.PI / 2))
    const stones = [-0.2, 0.2].map((z, n) => world.addItem({ id: 2 + n, kind: 'rock', variant: 0, scale: 1.6 }, vec3(stonesAt, 0.2, z), LEVEL))
    let water = { level: 0.15, current: 0 }
    const field: WaterField = { surfaceAt: () => water.level, velocityAt: () => ({ x: water.current, z: 0 }) }
    const wait = (seconds: number) => {
      for (let t = 0; t < seconds; t += STEP) {
        applyWater([stick, ...stones], field, STEP)
        world.step()
      }
    }
    return { world, stick, stones, wait, change: (next: Partial<typeof water>) => { water = { ...water, ...next } } }
  }

  it('comes to rest in a gentle current', () => {
    const { stick, wait, change } = pool(0.6)
    change({ current: 0.1 })
    wait(14)
    expect(isAwake(stick)).toBe(false)
    expect(stick.body.translation().x).toBeGreaterThan(0.05)
  })

  it('does not come to rest as long as it drifts, however slowly', () => {
    const { stick, wait, change } = pool(3)
    change({ current: 0.02 })
    wait(12)
    expect(isAwake(stick)).toBe(true)
    expect(stick.body.translation().x).toBeGreaterThan(0.1)
  })

  it('rises with the water', () => {
    const { stick, wait, change } = pool(3)
    wait(8)
    expect(isAwake(stick)).toBe(false)
    const { y } = stick.body.translation()
    change({ level: 0.2 })
    wait(2)
    expect(stick.body.translation().y - y).toBeCloseTo(0.05, 2)
  })

  it('rises with the water also if it takes its time', () => {
    const { stick, wait, change } = pool(3)
    wait(8)
    const { y } = stick.body.translation()
    for (let n = 1; n <= 40; n++) {
      change({ level: 0.15 + 0.001 * n })
      wait(0.1)
    }
    wait(1)
    expect(stick.body.translation().y - y).toBeGreaterThan(0.03)
  })

  it('goes along when the current sets in', () => {
    const { stick, wait, change } = pool(3)
    wait(8)
    const { x } = stick.body.translation()
    change({ current: 0.2 })
    wait(3)
    expect(stick.body.translation().x - x).toBeGreaterThan(0.2)
  })

  it('goes on when the stones in its way are taken away', () => {
    const { world, stick, stones, wait, change } = pool(0.6)
    change({ current: 0.1 })
    wait(14)
    expect(isAwake(stick)).toBe(false)
    const { x } = stick.body.translation()
    for (const stone of stones) world.setStored(stone, true)
    wait(3)
    expect(stick.body.translation().x - x).toBeGreaterThan(0.2)
  })

  it.each([0.08, -1])('comes down when the water falls at once, to %f m', (level) => {
    const { stick, wait, change } = pool(3)
    wait(8)
    expect(isAwake(stick)).toBe(false)
    const { y } = stick.body.translation()
    change({ level })
    wait(1)
    expect(y - stick.body.translation().y).toBeGreaterThan(0.05)
  })

  it('is not said to lie there for good: the water may be lower when the walk goes on', () => {
    const { world, stick, stones, wait } = pool(3)
    wait(8)
    expect(isAwake(stick)).toBe(false)
    expect(world.isAtRest(stick)).toBe(false)
    expect(stones.map((stone) => world.isAtRest(stone))).toEqual([true, true])
  })
})

describe('a stone that another player has put into the stream', () => {
  it('lies there exactly as they say, whatever the water does', () => {
    const { submerged } = sim.get(Adrift)
    const stone = [...sim.physics.nearby].find((item) => item.kind === 'rock' && (submerged.get(item.id) ?? 0) > 0.5 && item.body.isSleeping())!
    const { x, y, z } = stone.body.translation()
    // It lies a little differently where they are.
    const at = vec3(x, y + 0.004, z)
    sim.physics.layStill(stone, at, stone.body.rotation())
    run(0.2)
    expect(isAwake(stone)).toBe(false)
    expect(distance(stone.body.translation(), at)).toBeLessThan(1e-5)
  })
})

describe('a thing that was still falling when the player went away', () => {
  it('falls on when they come back', () => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, 0.5)
    const [falling, lying] = [3, 0.12].map((y, id) => world.addItem({ id, kind: 'rock', variant: 0, scale: 1 }, vec3(id, y, 0), LEVEL))
    world.gather(0)
    for (let n = 0; n < 12; n++) world.step()
    lying!.body.sleep()
    world.gather(400)
    const left = falling!.body.translation().y
    for (let t = 0; t < 2; t += STEP) world.step()
    expect(falling!.body.translation().y).toBe(left)
    world.gather(0)
    expect(isAwake(falling!)).toBe(true)
    expect(isAwake(lying!)).toBe(false)
    for (let t = 0; t < 2; t += STEP) world.step()
    expect(falling!.body.translation().y).toBeLessThan(0.3)
  })
})

describe('a stone whose support is taken away', () => {
  /** The flattest of the stones: it stays where it is put. */
  const SLAB = 8
  const slab = (world: PhysicsWorld, id: number, scale: number, at: Vec3) => world.addItem({ id, kind: 'rock', variant: SLAB, scale }, at, LEVEL)

  it('falls, also if something else is laid down at the same moment', () => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, 0.5)
    const [below, above, other] = [slab(world, 1, 2.2, vec3(0, 0.1, 0)), slab(world, 2, 0.8, vec3(0, 0.25, 0)), slab(world, 3, 1, vec3(3, 0.1, 0))]
    for (let t = 0; t < 3; t += STEP) world.step()
    expect([below, above, other].filter(isAwake)).toEqual([])
    const { y } = above.body.translation()
    world.setStored(below, true)
    world.layStill(other, other.body.translation(), other.body.rotation())
    for (let t = 0; t < 1; t += STEP) world.step()
    expect(y - above.body.translation().y).toBeGreaterThan(0.1)
  })

  it('falls, whenever that happens', () => {
    /** Steps between two looks for things that have come to rest. With one more in every round it happens at another moment between them. */
    const LOOK = 16
    const { x, z } = sim.player.feet
    const at = { x: x + 4, z: z + 2 }
    const ground = sim.ground.heightAt(at.x, at.z)
    const [below, above] = [slab(sim.physics, 90_001, 2.2, vec3(at.x, ground + 0.3, at.z)), slab(sim.physics, 90_002, 0.8, vec3(at.x, ground + 0.8, at.z))]
    run(1)
    const [lies, turn] = [below.body.translation(), below.body.rotation()]
    const fallen = Array.from({ length: LOOK }, () => {
      sim.physics.setStored(below, false)
      below.body.setTranslation(lies, true)
      below.body.setRotation(turn, true)
      above.body.setTranslation(vec3(lies.x, lies.y + 0.15, lies.z), true)
      above.body.setRotation(LEVEL, true)
      let step = 0
      // The lower one stirs a little, which keeps both of them awake.
      steps(8 * LOOK, () => { below.body.setLinvel(vec3(step++ % 16 < 8 ? 0.02 : -0.02, below.body.linvel().y, 0), true) })
      const { y } = above.body.translation()
      sim.physics.setStored(below, true)
      steps(2 * LOOK + 1)
      return y - above.body.translation().y
    })
    for (const { id, body } of [below, above]) {
      sim.physics.items.delete(id)
      body.setEnabled(false)
    }
    expect(Math.min(...fallen)).toBeGreaterThan(0.05)
  })
})

describe('a stone that leans on a stick', () => {
  /** Both are awake, and the stick is pulled away from under the stone within the next second. */
  const scene = () => {
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, 0.5)
    const stick = world.addItem({ id: 1, kind: 'stick', variant: 0, scale: 1 }, vec3(0, 0.05, 0), LEVEL)
    const stone = world.addItem({ id: 2, kind: 'rock', variant: 0, scale: 1 }, vec3(0, 0.25, 0), LEVEL)
    for (let t = 0; t < 1; t += STEP) world.step()
    stick.body.wakeUp()
    stone.body.wakeUp()
    const pullAway = () => {
      for (let t = 0; t < 2; t += STEP) {
        stick.body.setLinvel(vec3(0, 0, t < 1 ? 1.5 : 0), true)
        world.step()
      }
    }
    return { world, stick, stone, pullAway }
  }
  const height = ({ body }: Item) => body.translation().y

  it('does not sink when another player says that it lies still', () => {
    const { world, stone, pullAway } = scene()
    world.layStill(stone, stone.body.translation(), stone.body.rotation())
    pullAway()
    expect(height(stone)).toBeGreaterThan(0.03)
  })

  it.each([0, 1, 2])('does not sink when the stick is pulled away %i steps after both fell asleep', (steps) => {
    const { world, stick, stone, pullAway } = scene()
    world.rest([stick, stone])
    for (let n = 0; n < steps; n++) world.step()
    pullAway()
    expect(height(stone)).toBeGreaterThan(0.03)
  })

  it('does not even sink by a millimetre while both fall asleep', () => {
    const { world, stick, stone } = scene()
    const before = height(stone)
    world.rest([stick, stone])
    for (let t = 0; t < 1; t += STEP) world.step()
    expect(isAwake(stone)).toBe(false)
    expect(Math.abs(height(stone) - before)).toBeLessThan(1e-5)
  })

  it('has its weight again afterwards', () => {
    const { world, stick, stone } = scene()
    world.rest([stick, stone])
    for (let t = 0; t < 0.5; t += STEP) world.step()
    stone.body.setTranslation(vec3(0, 1, 1), true)
    for (let t = 0; t < 1.5; t += STEP) world.step()
    expect(height(stone)).toBeLessThan(0.2)
  })

  it('does not sink when the player has gone just so far that only the stick is still near', () => {
    const { world, stick, stone, pullAway } = scene()
    stick.body.setTranslation(vec3(stick.body.translation().x - 0.02, stick.body.translation().y, 0), true)
    const border = (stick.body.translation().x + stone.body.translation().x) / 2
    world.gather(border - NEARBY)
    pullAway()
    expect(height(stone)).toBeGreaterThan(0.03)
  })

  it('stays as it is, together with the stick, when the player has gone further', () => {
    const { world, stick, stone, pullAway } = scene()
    const before = places([stick, stone])
    world.gather(NEARBY + 1)
    for (let t = 0; t < 1; t += STEP) world.step()
    // One more step may have been on its way.
    for (const [n, { at }] of places([stick, stone]).entries()) expect(distance(at, before[n]!.at)).toBeLessThan(0.005)
    world.gather(0)
    pullAway()
    expect(height(stone)).toBeGreaterThan(0.03)
  })

  it('lies exactly as it lay in an earlier walk, and sleeps', () => {
    const lay = places([scene().stick, scene().stone])
    const world = new PhysicsWorld()
    world.addGround(() => 0, { minX: -5, maxX: 5, minZ: -5, maxZ: 5 }, 0.5)
    for (const { id, at, turn } of lay) world.addLying({ id, kind: id === 1 ? 'stick' : 'rock', variant: 0, scale: 1 }, { position: at, rotation: turn, awake: false, fast: false })
    const again = [...world.items.values()]
    for (let t = 0; t < 1; t += STEP) world.step()
    for (const [n, { at }] of places(again).entries()) expect(distance(at, lay[n]!.at)).toBeLessThan(1e-5)
    expect(again.filter(isAwake)).toEqual([])
  })
})

describe('an earlier walk that goes on', () => {
  it('finds everything asleep that was asleep, at the same place to a tenth of a millimetre', () => {
    const walk = sim.remember({ yaw: 0, pitch: 0 })
    const again = new Simulation(layout, DEFAULT_SETTINGS, undefined, 5, readWalk(writeWalk(walk), layout)!)
    const lay = new Map(walk.things.filter(({ awake }) => !awake).map(({ id, position }) => [id, position]))
    expect(lay.size).toBeGreaterThan(200)
    for (let n = 0; n < 5; n++) again.step(IDLE, 0)
    const items = [...again.physics.nearby].filter(({ id }) => lay.has(id))
    // What the water carries wakes up as soon as it feels it.
    expect(items.filter((item) => isAwake(item) && !again.get(Adrift).isAfloat(item.id)).length).toBeLessThan(10)
    const slipped = items.filter((item) => !isAwake(item) && distance(item.body.translation(), lay.get(item.id)!) > 1e-4)
    expect(slipped.map(({ kind, id }) => `${kind} ${id}`)).toEqual([])
  })
})
