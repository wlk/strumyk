import { beforeAll, describe, expect, it } from 'vitest'
import { gazeOf } from '../src/game/ownPosture'
import { Simulation, viewDirection, type GameEvent } from '../src/game/simulation'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { MAX_SLOTS } from '../src/sim/blockage'
import { createLayout } from '../src/world/layout'
import { DEFAULT_SETTINGS } from '../src/config/settings'
import { START } from '../src/world/places'
import { streamDistance, zAt } from '../src/world/stream'

const layout = createLayout(7)
let sim: Simulation
const run = (seconds: number, intent = IDLE, pitch = -0.1): readonly GameEvent[] => {
  const events: GameEvent[] = []
  for (let t = 0; t < seconds; t += STEP) {
    sim.step(intent, pitch)
    events.push(...sim.takeEvents())
  }
  return events
}

/** The whole world is built once: these tests build on each other like a short play session. */
describe('a play session', () => {
  beforeAll(async () => {
    await loadRapier()
    sim = new Simulation(layout, { ...DEFAULT_SETTINGS, season: 'lateAutumn', weather: 'fog' }, { settleSeconds: 1, waterSeconds: 1 })
  }, 60_000)

  it('starts on dry ground beside a running stream', () => {
    const { feet } = sim.player
    expect(sim.water.sim.depthAt(feet.x, feet.z)).toBeLessThan(0.02)
    expect(Math.abs(streamDistance(feet.x, feet.z))).toBeLessThan(4)
    expect(sim.water.sim.volume()).toBeGreaterThan(1)
    // Room for at least as many blocked cells again, for dams of any size.
    expect(sim.water.sim.blockage.overflow).toBe(0)
    expect(sim.water.sim.blockage.size).toBeLessThan(MAX_SLOTS / 2)
  })

  it('begins with a deer in view, before anything has moved', () => {
    expect(sim.wildlife.animals).toHaveLength(0)
    sim.welcome('lateAutumn', START.yaw)
    const [deer] = sim.wildlife.animals
    expect(deer!.action).toBe('graze')
    const { feet } = sim.player
    expect(Math.hypot(deer!.position.x - feet.x, deer!.position.z - feet.z)).toBeLessThan(18)
  })

  it('is quiet when nothing happens: things wedged in the banks do not rattle', () => {
    // The forest had only a second to settle here: meanwhile a last log slips down the bank of the ravine, sooner or later.
    run(20)
    expect(run(4).filter((e) => e.type === 'impact').length).toBeLessThan(8)
  })

  it('walks and reports steps', () => {
    const from = sim.player.feet
    const events = run(2, { ...IDLE, forward: 1, yaw: -Math.PI / 2 })
    expect(sim.player.feet.x - from.x).toBeGreaterThan(2)
    expect(events.filter((e) => e.type === 'step').length).toBeGreaterThan(1)
  })

  it('tells how far the player is into a step, and begins the next one when it is heard', () => {
    const walk = { ...IDLE, forward: 1, yaw: -Math.PI / 2 }
    let { count, progress } = sim.stride
    for (let t = 0; t < 2; t += STEP) {
      const heard = run(STEP / 2, walk).filter((e) => e.type === 'step').length
      const now = sim.stride
      expect(now.count).toBe(count + heard)
      expect(now.progress).toBeGreaterThanOrEqual(heard ? 0 : progress)
      expect(now.progress).toBeLessThanOrEqual(1)
      ;({ count, progress } = now)
    }
    expect(count).toBeGreaterThan(3)
  })

  it('shakes a wet tree by hand and releases drops', () => {
    run(8)
    const tree = layout.trees.find((t) => t.x > 10 && t.x < 80 && Math.abs(streamDistance(t.x, t.z)) < 4)!
    sim.shakeTree(tree.id, 1, 1, 0)
    const shake = sim.takeEvents().find((e) => e.type === 'shake')
    expect(shake).toMatchObject({ treeId: tree.id, snow: 0 })
    expect(shake?.type === 'shake' && shake.drops).toBeGreaterThan(0.2)
  })

  it('a rock thrown into the stream splashes', () => {
    const rock = [...sim.physics.items.values()].find((i) => i.kind === 'rock')!
    // The deepest place nearby: where the stream is shallow the rock may land on another one.
    const places = Array.from({ length: 40 }, (_, i) => 14 + i * 0.4).flatMap((px) => Array.from({ length: 40 }, (_, k) => ({ x: px, z: zAt(px, -2 + k * 0.1) })))
    const { x, z } = places.reduce((best, at) => (sim.water.sim.depthAt(at.x, at.z) > sim.water.sim.depthAt(best.x, best.z) ? at : best))
    rock.body.setTranslation({ x, y: sim.water.sim.surfaceAt(x, z)! + 1.5, z }, true)
    rock.body.setLinvel({ x: 0, y: -2, z: 0 }, true)
    expect(run(1).some((e) => e.type === 'splash')).toBe(true)
  })

  it('a thrown item that hits a tree also shakes it', () => {
    const rock = [...sim.physics.items.values()].find((i) => i.kind === 'rock' && i.scale > 0.8)!
    const tree = layout.trees.find((t) => t.x > 10 && t.x < 80 && t.scale > 0.7 && t.species < 3)!
    rock.body.setTranslation({ x: tree.x - 1.5, y: tree.y + 1.2, z: tree.z }, true)
    rock.body.setLinvel({ x: 9, y: 0.8, z: 0 }, true)
    const events = run(0.6)
    expect(events.some((e) => e.type === 'impact' && e.surface === 'wood')).toBe(true)
    expect(events.some((e) => e.type === 'shake' && e.treeId === tree.id)).toBe(true)
  })

  it('brings lost items back', () => {
    const { feet } = sim.player
    const item = [...sim.physics.nearby].find((i) => i.kind === 'stick' && Math.hypot(i.body.translation().x - feet.x, i.body.translation().z - feet.z) > 40)!
    // Not where it lies now: the stream may have carried it along.
    const { x, z } = layout.items[item.id]!
    item.body.setTranslation({ x: feet.x, y: -30, z: feet.z }, true)
    run(1.5)
    const p = item.body.translation()
    expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(3)
    expect(p.y).toBeGreaterThan(sim.ground.heightAt(p.x, p.z) - 0.1)
  })

  it('the shovel stands in the forest until it is found, and digging lowers bed and ground alike', () => {
    const shovel = sim.physics.items.get(sim.shovelId)!
    const before = shovel.body.translation()
    run(1)
    expect(shovel.body.translation()).toEqual(before)
    const spot = layout.shovelSpots[0]!
    sim.player.teleport(spot.x - 1.2, spot.z)
    run(0.2)
    expect(sim.gear.hands.take(sim.shovelId)).toBe('held')
    // Bare ground: no stone to hit and no roots within reach of the blade.
    const bare = [58, 60, 62, 64, 66, 68].find((x) => {
      sim.player.teleport(x, sim.ground.minZ + 9)
      run(0.3, { ...IDLE, yaw: -Math.PI / 2 }, -0.9)
      const at = sim.gear.digSpot()
      return at && layout.trees.every((t) => Math.hypot(t.x - at.x, t.z - at.z) > 1)
    })
    expect(bare).toBeDefined()
    sim.gear.primaryStart()
    const events = run(1.2, { ...IDLE, yaw: -Math.PI / 2 }, -0.9)
    sim.gear.primaryEnd({ x: 0, y: 0, z: 0 })
    const soil = events.find((e) => e.type === 'soil')
    expect(soil).toMatchObject({ action: 'dig' })
    expect(sim.ground.volumeChange()).toBeLessThan(-0.005)
    const { sim: water } = sim.water
    const open = Array.from({ length: Math.floor(water.bed.length / 97) }, (_, n) => n * 97).filter((c) => water.isOpen(Math.floor(c / water.nz)))
    expect(open.length).toBeGreaterThan(1000)
    for (const c of open) expect(water.bed[c]).toBeCloseTo(sim.ground.cellHeight(c), 5)
    sim.gear.putDown()
    run(1)
    expect(shovel.body.translation().y).toBeGreaterThan(sim.ground.heightAt(shovel.body.translation().x, shovel.body.translation().z) - 0.1)
  })

  it('somebody who crouches creeps on while the hands reach for a rock', () => {
    const { id, body } = [...sim.physics.items.values()].filter((i) => i.kind === 'rock').sort((a, b) => a.mass - b.mass)[2]!
    // Where no tree is in the way, neither behind the player nor ahead.
    const x = Array.from({ length: 60 }, (_, i) => 52 + i * 0.5).find((at) => layout.trees.every((t) => Math.hypot(t.x - at, t.z - zAt(at, -4)) > 2.5))!
    // The keys may come at any moment of the pick-up.
    for (const late of [0, 0.15, 0.3, 0.45, 0.6]) {
      sim.teleport(x, zAt(x, -4))
      const { feet } = sim.player
      body.setTranslation({ x: feet.x + 1.2, y: feet.y + 0.4, z: feet.z }, true)
      body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      run(1.5, { ...IDLE, crouch: true })
      const [eye, at] = [sim.player.eye(1), body.translation()]
      const intent = { ...IDLE, crouch: true, yaw: Math.atan2(eye.x - at.x, eye.z - at.z) }
      const pitch = Math.atan2(at.y - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z))
      run(0.1, intent, pitch)
      sim.gear.use()
      expect(sim.hands.item?.id).toBe(id)
      run(late, intent, pitch)
      const from = sim.player.feet
      run(0.7, { ...intent, forward: -1 }, pitch)
      expect(Math.hypot(sim.player.feet.x - from.x, sim.player.feet.z - from.z), `${late} s after the key`).toBeGreaterThan(0.3)
      sim.gear.putDown()
      // Somebody who backed away goes closer again before the rock is laid down.
      run(2, IDLE)
    }
  })

  it('somebody who crouches lays a rock where they look, and somebody who stands lets it go', () => {
    const { id, body } = [...sim.physics.items.values()].filter((i) => i.kind === 'rock').sort((a, b) => a.mass - b.mass)[2]!
    const x = Array.from({ length: 60 }, (_, i) => 52 + i * 0.5).find((at) => layout.trees.every((t) => Math.hypot(t.x - at, t.z - zAt(at, -4)) > 2.5))!
    const lies = (crouch: boolean): { readonly atOnce: boolean; readonly off: number } => {
      sim.teleport(x, zAt(x, -4))
      const intent = { ...IDLE, crouch, yaw: -Math.PI / 2 }
      run(1, intent, -0.9)
      expect(sim.gear.hands.take(id)).toBe('held')
      run(1.5, intent, -0.9)
      const spot = sim.physics.castRay(gazeOf(sim, intent.yaw, -0.9).eye, viewDirection(intent.yaw, -0.9), 5)!.point
      sim.gear.putDown()
      const atOnce = body.isDynamic()
      run(3, intent, -0.9)
      expect(body.isDynamic()).toBe(true)
      return { atOnce, off: Math.hypot(body.translation().x - spot.x, body.translation().z - spot.z) }
    }
    expect(lies(false).atOnce).toBe(true)
    const low = lies(true)
    expect(low.atOnce).toBe(false)
    expect(low.off).toBeLessThan(0.05)
  })

  it('a rock in the forest stays where it lies when somebody walks into it', () => {
    const { body, mass } = [...sim.physics.items.values()].filter((i) => i.kind === 'rock').sort((a, b) => a.mass - b.mass).find((i) => i.mass > 10)!
    const x = Array.from({ length: 60 }, (_, i) => 52 + i * 0.5).find((at) => layout.trees.every((t) => Math.hypot(t.x - at - 1.5, t.z - zAt(at, -4)) > 3))!
    sim.teleport(x, zAt(x, -4))
    const { feet } = sim.player
    body.setTranslation({ x: feet.x + 1.4, y: feet.y + 0.4, z: feet.z }, true)
    body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    run(1.5)
    const from = { ...body.translation() }
    run(2.5, { ...IDLE, forward: 1, yaw: -Math.PI / 2 })
    const to = body.translation()
    expect(Math.hypot(to.x - from.x, to.z - from.z), `${mass.toFixed(1)} kg`).toBeLessThan(0.05)
    expect(sim.player.feet.x).toBeGreaterThan(from.x + 0.5)
  })

  it('changes smoothly to winter', () => {
    sim.configure({ ...DEFAULT_SETTINGS, season: 'winter', weather: 'snow' })
    const before = sim.environment.snowCover
    run(0.2)
    expect(sim.environment.snowCover).toBeGreaterThan(before)
    expect(sim.environment.snowCover).toBeLessThan(0.5)
    run(12)
    expect(sim.environment.snowCover).toBeGreaterThan(0.8)
  })
})
