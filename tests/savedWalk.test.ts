import { beforeAll, describe, expect, it } from 'vitest'
import { distance } from '../src/core/math'
import type { SavedWalk } from '../src/game/savedWalk'
import type { Simulation } from '../src/game/simulation'
import { loadRapier } from '../src/physics/physicsWorld'
import { countOf } from '../src/player/backpack'
import { OLD_SHAPES } from '../src/world/kinds'
import { LANDMARKS } from '../src/world/landmarks'
import { zAt } from '../src/world/stream'
import { at, buildDam, DAM, layout, level, reload, run, start, thing, VIEW, type Point } from './savedWalks'

describe('a walk that goes on after a reload', () => {
  let before: Simulation
  let after: Simulation
  let walk: SavedWalk
  const ids = { rocks: [] as number[], packed: [] as number[], held: -1, pile: [] as number[] }
  const pond = { free: 0, before: 0, after: 0 }
  const pile = new Map<number, Point>()

  beforeAll(async () => {
    await loadRapier()
    before = start(2)
    run(before, 0.5)
    // Everything comes from the ravine, where the walk began, and is used 60 metres further down.
    // Only angular stones: round ones roll away with the top of the pile when that is pushed.
    const small = [...before.physics.items.values()].filter(({ id, kind, mass }) => kind === 'rock' && mass < 5 && layout.items[id]!.variant < OLD_SHAPES.rock)
    const sticks = [...before.physics.items.values()].filter(({ kind }) => kind === 'stick')
    ids.pile = small.slice(0, 3).map(({ id }) => id)
    ids.packed = small.slice(3, 5).map(({ id }) => id)
    ids.held = sticks[0]!.id
    const oaks = LANDMARKS.find(({ id }) => id === 'oaks')!
    before.teleport(oaks.x, oaks.z + 2)
    pond.free = buildDam(before)
    before.ground.dig(76, zAt(76, 5))
    ids.pile.forEach((id, n) => thing(before, id).body.setTranslation({ x: 76, y: before.ground.heightAt(76, zAt(76, -5)) + 0.3 + n * 0.45, z: zAt(76, -5) }, true))
    const shovel = thing(before, before.shovelId)
    before.gear.hands.take(before.shovelId)
    before.gear.putDown()
    // From so high that no end of it is in the ground: there it would stand, and fall over some seconds later.
    shovel.body.setTranslation({ x: 78, y: before.ground.heightAt(78, zAt(78, 5)) + 0.8, z: zAt(78, 5) }, true)
    before.gear.resume({ pack: { slots: [null, ids.packed, null, null, null, null, null, null], soil: 0.05 }, hand: { id: ids.held, slot: 4 } })
    run(before, 8)
    walk = before.remember(VIEW)
    pond.before = level(before, DAM - 1.5)
    for (const id of ids.pile) pile.set(id, at(before, id))
    after = reload(walk)
    pond.after = level(after, DAM - 1.5)
  }, 180_000)

  it('stands where the player stood', () => {
    expect(distance(after.player.feet, before.player.feet)).toBeLessThan(0.1)
    run(after, 0.5)
    expect(distance(after.player.feet, before.player.feet)).toBeLessThan(0.1)
    expect(walk.player).toMatchObject(VIEW)
    expect(after.time).toBeGreaterThan(8)
  })

  it('keeps what was dug out and heaped up', () => {
    for (let d = -2.4; d <= 2.4; d += 0.3) expect(after.ground.changeAt(DAM, zAt(DAM, d))).toBeCloseTo(before.ground.changeAt(DAM, zAt(DAM, d)), 2)
    expect(before.ground.changeAt(76, zAt(76, 5))).toBeLessThan(-0.05)
    expect(after.ground.changeAt(76, zAt(76, 5))).toBeCloseTo(before.ground.changeAt(76, zAt(76, 5)), 2)
    expect(after.ground.volumeChange()).toBeCloseTo(before.ground.volumeChange(), 2)
    // The collider follows the same ground.
    const x = 76
    const hit = after.physics.castRay({ x, y: 60, z: zAt(x, 5) }, { x: 0, y: -1, z: 0 }, 120)!
    expect(hit.point.y).toBeCloseTo(after.ground.heightAt(x, zAt(x, 5)), 1)
  })

  it('the pond behind a dam is still full', () => {
    expect(pond.before).toBeGreaterThan(pond.free + 0.06)
    expect(Math.abs(pond.after - pond.before)).toBeLessThan(0.03)
  })

  it('things lie where they were left, also in a pile, and stay there', () => {
    run(after, 1)
    for (const [id, place] of pile) expect(distance(at(after, id), place), `rock ${id}`).toBeLessThan(0.05)
    expect(distance(at(after, after.shovelId), at(before, before.shovelId))).toBeLessThan(0.05)
  })

  it('things that lay still can be pushed again', () => {
    const top = thing(after, ids.pile.at(-1)!)
    const from = at(after, top.id)
    top.body.applyImpulse({ x: top.mass * 3, y: top.mass, z: 0 }, true)
    run(after, 1)
    expect(distance(at(after, top.id), from)).toBeGreaterThan(0.3)
  })

  it('gives back the backpack and the thing in the hand', () => {
    expect(after.gear.backpack.slots[1]?.items.map(({ id }) => id)).toEqual(ids.packed)
    expect(countOf(after.gear.backpack, 'rock')).toBe(2)
    expect(after.gear.backpack.soil).toBeCloseTo(0.05, 6)
    expect(after.hands.item?.id).toBe(ids.held)
    expect(after.gear.selectedSlot).toBe(4)
    after.gear.selectSlot(1)
    run(after, 0.2)
    expect(after.hands.item?.id).toBe(ids.packed[1])
    expect(after.gear.backpack.slots[4]?.items.map(({ id }) => id)).toEqual([ids.held])
  })

  it('knows the places that were found', () => {
    expect(before.discovered.map(({ id }) => id)).toContain('oaks')
    expect(walk.places).toContain('oaks')
    const news: string[] = []
    run(after, 0.6)
    for (const event of after.takeEvents()) if (event.type === 'discovery') news.push(event.landmark.id)
    expect(news).not.toContain('oaks')
    expect(after.discovered.map(({ id }) => id)).toContain('oaks')
  })

  it('takes nothing twice: things that were carried away are not at their old place as well', () => {
    after.teleport(9, zAt(9, -2.5))
    run(after, 0.5)
    // The one that was pushed may have taken the others along a little.
    for (const [id, place] of pile) if (id !== ids.pile.at(-1)) expect(distance(at(after, id), place)).toBeLessThan(0.3)
    expect(new Set(after.remember(VIEW).things.map(({ id }) => id)).size).toBe(after.remember(VIEW).things.length)
  })
})
