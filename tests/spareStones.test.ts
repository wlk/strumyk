import { beforeAll, describe, expect, it } from 'vitest'
import { readWalk, writeWalk } from '../src/game/savedWalk'
import type { Simulation } from '../src/game/simulation'
import { SpareStones } from '../src/game/systems/spareStones'
import { Stream } from '../src/game/systems/stream'
import { loadRapier, STEP, type Item } from '../src/physics/physicsWorld'
import { IDLE } from '../src/player/player'
import { CANYON, isOnCliff } from '../src/world/canyon'
import { zAt } from '../src/world/stream'
import { JETTY } from '../src/world/structures'
import { terrainHeight } from '../src/world/terrain'
import { isSpareStone } from '../src/world/thingNumbers'
import { trunkPieces } from '../src/world/treeShapes'
import { layout, reload, start, VIEW } from './savedWalks'
import { goesOn } from './session'

/** Nobody waits for stones any longer than this, and before the first time nobody looks whether they still roll, seconds. */
const ROLLS = { most: 6, least: 1 } as const
interface Place { readonly x: number; readonly z: number }

const given = (sim: Simulation): readonly Item[] => [...sim.physics.items.values()].filter(({ id }) => isSpareStone(layout, id))
const stonesOf = (sim: Simulation) => given(sim).filter(({ body }) => body.isEnabled()).map(({ body }) => body.translation())
const middleOf = (places: readonly Place[]): Place => ({ x: places.reduce((sum, { x }) => sum + x, 0) / places.length, z: places.reduce((sum, { z }) => sum + z, 0) / places.length })
const far = (a: Place, b: Place): number => Math.hypot(a.x - b.x, a.z - b.z)

beforeAll(loadRapier)

describe('somebody who asks for stones', () => {
  let sim: Simulation
  beforeAll(() => { sim = start() }, 120_000)

  const wait = (seconds: number, yaw = 0, pitch = 0): void => { for (let t = 0; t < seconds; t += STEP) sim.step({ ...IDLE, yaw }, pitch) }
  const untilTheyLie = (yaw = 0, pitch = 0): void => {
    for (let t = 0; t < ROLLS.most && (t < ROLLS.least || given(sim).some(({ body }) => body.isEnabled() && !body.isSleeping())); t += STEP) wait(STEP / 2, yaw, pitch)
  }
  /** Stand there, look at a point, and ask. */
  const ask = (from: Place, at: Place & { readonly y?: number }) => {
    sim.teleport(from.x, from.z)
    wait(0.3)
    const eye = sim.eyeAt(1)
    const yaw = Math.atan2(-(at.x - eye.x), -(at.z - eye.z))
    const pitch = Math.atan2((at.y ?? sim.ground.heightAt(at.x, at.z)) - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z))
    wait(0.1, yaw, pitch)
    const before = new Set(given(sim).map(({ id }) => id))
    const wish = sim.get(SpareStones).give()
    untilTheyLie(yaw, pitch)
    return { wish, stones: given(sim).filter(({ id }) => !before.has(id)).map((item) => ({ ...item.body.translation(), isAsleep: item.body.isSleeping(), mass: item.mass })) }
  }

  it('gets a small heap where they look, on top of each other, and it stays there', () => {
    const at = { x: 72, z: zAt(72, 5) }
    const { wish, stones } = ask({ x: 72, z: zAt(72, 8) }, at)
    expect(wish).toBe('given')
    expect(stones.length).toBeGreaterThanOrEqual(12)
    expect(stones.length).toBeLessThanOrEqual(20)
    expect(far(middleOf(stones), at)).toBeLessThan(1)
    for (const stone of stones) expect(far(stone, middleOf(stones))).toBeLessThan(0.95)
    const above = stones.map(({ x, y, z }) => y - sim.ground.heightAt(x, z))
    expect(Math.max(...above)).toBeGreaterThan(0.2)
    expect(Math.min(...above)).toBeGreaterThan(0)
    expect(stones.every(({ isAsleep }) => isAsleep)).toBe(true)
    // Something to throw, and something to build with.
    expect(Math.min(...stones.map(({ mass }) => mass))).toBeLessThan(4)
    expect(Math.max(...stones.map(({ mass }) => mass))).toBeGreaterThan(5)
  })

  it('gets the next heap beside the first one, not inside of it', () => {
    const at = middleOf(stonesOf(sim))
    const { wish, stones } = ask({ x: 72, z: zAt(72, 8) }, at)
    expect(wish).toBe('given')
    expect(far(middleOf(stones), at)).toBeGreaterThan(0.6)
    expect(far(middleOf(stones), at)).toBeLessThan(3)
  })

  it('gets them at the foot of a tree that is in the way, on their own side', () => {
    const tree = layout.trees.find(({ x, z, species, scale }) => x > 60 && x < 90 && Math.abs(z - zAt(x, 0)) < 9 && species === 0 && scale > 0.8)!
    const inward = Math.sign(zAt(tree.x, 0) - tree.z)
    const from = { x: tree.x, z: tree.z + inward * 2.8 }
    const { wish, stones } = ask(from, { x: tree.x, z: tree.z, y: terrainHeight(tree.x, tree.z) + 1.5 })
    expect(wish).toBe('given')
    expect(far(middleOf(stones), tree)).toBeLessThan(2.2)
    expect((middleOf(stones).z - tree.z) * inward).toBeGreaterThan(0)
    const [foot] = trunkPieces(tree)
    for (const stone of stones) expect(far(stone, tree)).toBeGreaterThan(foot!.radius)
  })

  it('gets them on the ground ahead when looking at the sky', () => {
    const from = { x: 80, z: zAt(80, 6) }
    const { wish, stones } = ask(from, { x: 86, z: zAt(86, 6), y: 60 })
    expect(wish).toBe('given')
    expect(far(middleOf(stones), from)).toBeLessThan(5)
    for (const { x, y, z } of stones) expect(y - sim.ground.heightAt(x, z)).toBeLessThan(0.7)
  })

  it('gets them into the shallow stream, where they hold back the water, but never into a deep pond', () => {
    const [shallow, above] = [{ x: 60, z: zAt(60, 0) }, zAt(58.5, 0)]
    const before = sim.water.sim.surfaceAt(58.5, above)!
    expect(ask({ x: 60, z: zAt(60, 3) }, shallow).wish).toBe('given')
    goesOn(sim, [Stream], 20)
    expect(sim.water.sim.surfaceAt(58.5, above)!).toBeGreaterThan(before + 0.004)
    // Off the end of the jetty in the lake.
    const [end, deep] = [JETTY.reach[1] - 0.4, zAt(JETTY.x, JETTY.reach[1] + 3)]
    const { stones } = ask({ x: JETTY.x, z: zAt(JETTY.x, end) }, { x: JETTY.x, z: deep })
    expect(sim.water.sim.depthAt(JETTY.x, deep)).toBeGreaterThan(0.6)
    for (const { x, z } of stones) expect(sim.water.sim.depthAt(x, z)).toBeLessThan(0.7)
  })

  it('gets nothing on the walls of the canyon: at their foot, or not at all', () => {
    const x = (CANYON.from + CANYON.to) / 2
    const { stones } = ask({ x, z: zAt(x, 1.5) }, { x, z: zAt(x, 1.5) + 6, y: terrainHeight(x, zAt(x, 1.5)) + 3 })
    for (const stone of stones) expect(isOnCliff(stone.x, stone.z, 0)).toBe(false)
  })

  it('gets no more once all of them are given away', () => {
    sim.teleport(74, zAt(74, 9))
    let [wishes, last] = [0, 'given']
    // Without waiting for them to come down, all would be at the same place.
    for (; wishes < 40 && last === 'given'; wishes++) {
      last = sim.get(SpareStones).give()
      wait(1.2, wishes * 0.7, -0.5)
    }
    expect(last).not.toBe('given')
    expect(given(sim).length).toBeGreaterThan(100)
  }, 120_000)

  it('finds them after a reload, where they were and in the backpack', () => {
    untilTheyLie()
    const packed = given(sim).find(({ mass }) => mass < 5)!
    sim.gear.resume({ pack: { slots: [null, [packed.id], null, null, null, null, null, null], soil: 0 }, hand: null })
    // What lay on it falls first.
    untilTheyLie()
    const before = sim.remember(VIEW)
    const after = reload(before)
    const kept = before.things.filter(({ id }) => isSpareStone(layout, id))
    expect(kept.length).toBeGreaterThan(20)
    // One or the other still creeps down a bank.
    const lying = kept.filter(({ awake }) => !awake)
    expect(lying.length).toBeGreaterThan(kept.length * 0.9)
    expect(kept.map(({ id }) => id)).not.toContain(packed.id)
    expect(after.gear.backpack.slots[1]?.items).toMatchObject([{ id: packed.id }])
    expect(after.physics.items.get(packed.id)).toMatchObject({ kind: 'rock', variant: packed.variant, scale: packed.scale })
    for (const { id, position } of lying) {
      after.teleport(position.x, position.z + 2)
      const now = after.physics.items.get(id)!.body.translation()
      expect(Math.hypot(now.x - position.x, now.y - position.y, now.z - position.z), `${id}`).toBeLessThan(0.05)
    }
  }, 120_000)
})

describe('somebody whose stones lie far away', () => {
  /** So far apart that neither place is there while the player is at the other one, metres. */
  const [here, there] = [72, 330]
  const idsOf = (things: readonly { readonly id: number }[]): readonly number[] => things.map(({ id }) => id).filter((id) => isSpareStone(layout, id)).sort((a, b) => a - b)
  const askAt = (sim: Simulation, x: number): void => {
    sim.teleport(x, zAt(x, 8))
    for (let t = 0; t < 0.4; t += STEP) sim.step(IDLE, -0.6)
    expect(sim.get(SpareStones).give()).toBe('given')
    for (let t = 0; t < ROLLS.least; t += STEP) sim.step(IDLE, -0.6)
  }

  it('gets others after a reload, and loses neither them nor the walk', () => {
    const before = start()
    askAt(before, here)
    const first = idsOf([...before.physics.items.values()])
    before.teleport(there, zAt(there, 8))
    const after = reload(before.remember(VIEW))
    expect(idsOf([...after.physics.items.values()])).toEqual([])
    askAt(after, there)
    const second = idsOf([...after.physics.items.values()])
    expect(second).toHaveLength(first.length)
    expect(second.filter((id) => first.includes(id))).toEqual([])
    const kept = readWalk(writeWalk(after.remember(VIEW)), layout)
    expect(idsOf(kept?.things ?? [])).toEqual([...first, ...second])
    after.teleport(here, zAt(here, 8))
    expect(idsOf([...after.physics.items.values()])).toEqual([...first, ...second])
  }, 120_000)
})
