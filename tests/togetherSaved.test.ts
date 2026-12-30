import { beforeAll, describe, expect, it } from 'vitest'
import { readWalk, writeWalk, type LyingThing } from '../src/game/savedWalk'
import { loadRapier } from '../src/physics/physicsWorld'
import { LANDMARKS } from '../src/world/landmarks'
import type { ItemSpawn } from '../src/world/layout'
import { START } from '../src/world/places'
import { zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { spareStones } from '../src/world/thingNumbers'
import { LAYOUT, TestRelay, together, walker, type Walker } from './roomRelay'

beforeAll(loadRapier)

interface Point { readonly x: number; readonly y: number; readonly z: number }
const VIEW = { yaw: 0, pitch: 0 }
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 }
const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const at = ({ sim }: Walker, id: number): Point => sim.physics.items.get(id)!.body.translation()
const lying = (things: readonly LyingThing[], id: number): Point => things.find((thing) => thing.id === id)!.position

/** Stones that somebody asked for on an earlier walk, and left behind in a row. */
const stonesLeftAt = (x: number): readonly LyingThing[] => spareStones(LAYOUT).slice(0, 3).map(({ id }, n) => {
  const place = { x: x + n * 0.7, z: zAt(x, 7) }
  return { id, position: { ...place, y: terrainHeight(place.x, place.z) + 0.15 }, rotation: UPRIGHT, awake: false, fast: false }
})

describe('a saved walk as the forest of a room', () => {
  it('lies as it was left for whoever comes later, also far away, and also once the one who left it so is gone', () => {
    const relay = new TestRelay()
    const guest = walker()
    // The earlier walk: this forest, with one rock carried along the bank and another one moved far down the stream.
    const untouched = guest.sim.remember(VIEW)
    const near = untouched.things.find(({ id, position }) => LAYOUT.items[id]?.kind === 'rock' && Math.abs(position.x - START.x) < 12)!
    const [grown, thrown] = LAYOUT.items.filter(({ id, kind, x }) => kind === 'rock' && x > START.x + 200 && !guest.sim.physics.items.has(id)) as [ItemSpawn, ItemSpawn]
    const carried = { x: near.position.x + 4, z: near.position.z }
    const moved: readonly LyingThing[] = [
      { id: near.id, position: { ...carried, y: guest.sim.ground.heightAt(carried.x, carried.z) + 0.4 }, rotation: UPRIGHT, awake: true, fast: false },
      { id: grown.id, position: { x: grown.x + 1.5, y: terrainHeight(grown.x + 1.5, grown.z) + 0.3, z: grown.z }, rotation: UPRIGHT, awake: false, fast: false },
    ]
    const far = moved[1]!
    // The player went away while this one was still falling.
    const falling: LyingThing = { id: thrown.id, position: { x: thrown.x, y: terrainHeight(thrown.x, thrown.z) + 2, z: thrown.z }, rotation: UPRIGHT, awake: true, fast: false }
    const walk = readWalk(writeWalk({ ...untouched, things: [...untouched.things.filter(({ id }) => id !== near.id), ...moved, falling] }), LAYOUT)!

    const host = walker({}, 0, walk)
    expect(host.sim.waiting.map(({ id }) => id)).toContain(far.id)
    host.enter(relay)
    together(relay, [host], 2)
    expect(apart(at(host, near.id), near.position)).toBeGreaterThan(2)

    guest.enter(relay)
    together(relay, [host, guest], 1.5)
    expect(guest.said).toEqual(['arrived'])
    expect(apart(at(guest, near.id), at(host, near.id))).toBeLessThan(0.05)
    // Too far away to exist for either of them: the guest knows it by word, and their own saved walk holds it.
    expect(guest.sim.physics.items.has(far.id)).toBe(false)
    expect(apart(lying(guest.shared.farThings, far.id), far.position)).toBeLessThan(0.01)
    // Nobody may be told that it lies there, or it would hang in the air for them.
    expect(guest.shared.farThings.filter(({ id }) => id === far.id || id === falling.id).map(({ id, awake }) => [id, awake])).toEqual([[far.id, false], [falling.id, true]])
    const kept = readWalk(writeWalk(guest.sim.remember(VIEW, guest.shared.farThings)), LAYOUT)!
    expect(apart(lying(kept.things, far.id), far.position)).toBeLessThan(0.01)
    expect(apart(lying(kept.things, near.id), at(host, near.id))).toBeLessThan(0.05)
    expect(new Set(kept.things.map(({ id }) => id)).size).toBe(kept.things.length)

    host.leave()
    const third = walker()
    // The third one was in this room before: the map and the time are their own, the forest is told by the others.
    const place = LANDMARKS.at(-1)!
    third.sim.recall({ seconds: 500, logged: { seconds: 400, metres: 900 }, places: [place.id], sights: [] })
    third.enter(relay)
    together(relay, [guest, third], 1.5)
    expect(third.said).toEqual(['arrived'])
    expect(third.sim.discovered).toContainEqual(place)
    expect(third.sim.remember(VIEW).seconds).toBeGreaterThan(500)
    expect(third.sim.remember(VIEW).logged).toMatchObject({ metres: expect.closeTo(900, 0) })
    expect(apart(at(third, near.id), at(guest, near.id))).toBeLessThan(0.05)
    expect(apart(lying(third.shared.farThings, far.id), far.position)).toBeLessThan(0.01)
  }, 180_000)

  it('holds the stones that somebody asked for, each of them once, also if another player moves one before their owner comes back to it', () => {
    const relay = new TestRelay()
    const x = START.x + 260
    const stones = stonesLeftAt(x)
    const guest = walker()
    const untouched = guest.sim.remember(VIEW)
    const host = walker({}, 0, readWalk(writeWalk({ ...untouched, things: [...untouched.things, ...stones] }), LAYOUT)!)
    host.enter(relay)
    guest.enter(relay)
    together(relay, [host, guest], 1)
    guest.sim.teleport(x, zAt(x, 9))
    const [{ id, position: before }] = stones as [LyingThing]
    guest.sim.physics.items.get(id)!.body.setTranslation({ ...before, y: before.y + 0.4, z: before.z + 1.2 }, true)
    together(relay, [host, guest], 2)
    expect(apart(at(guest, id), before)).toBeGreaterThan(0.8)
    // The host only hears of it, so far.
    expect(apart(at(host, id), at(guest, id))).toBeLessThan(0.05)
    const ids = (): readonly number[] => host.sim.remember(VIEW, host.shared.farThings).things.map((thing) => thing.id)
    expect(ids()).toHaveLength(new Set(ids()).size)
    host.sim.teleport(x, zAt(x, 10))
    together(relay, [host, guest], 0.5)
    expect(ids()).toHaveLength(new Set(ids()).size)
    expect(ids()).toEqual(expect.arrayContaining(stones.map((stone) => stone.id)))
    expect(apart(at(host, id), at(guest, id))).toBeLessThan(0.05)
  }, 120_000)

  it('finds a stone where a guest left it who took it along in the backpack, before its owner ever came back to it', () => {
    const relay = new TestRelay()
    const x = START.x + 260
    const stones = stonesLeftAt(x)
    const guest = walker()
    const untouched = guest.sim.remember(VIEW)
    const host = walker({}, 0, readWalk(writeWalk({ ...untouched, things: [...untouched.things, ...stones] }), LAYOUT)!)
    host.enter(relay)
    guest.enter(relay)
    together(relay, [host, guest], 1)
    guest.sim.teleport(x, zAt(x, 9))
    together(relay, [host, guest], 0.5)
    const [{ id }] = stones as [LyingThing]
    guest.sim.gear.resume({ pack: { slots: [[id], null, null, null, null, null, null, null], soil: 0 }, hand: null })
    together(relay, [host, guest], 0.5)
    guest.sim.teleport(START.x + 6, zAt(START.x + 6, 8))
    together(relay, [host, guest], 0.5)
    const { x: leftX, z: leftZ } = guest.sim.player.feet
    guest.leave()
    together(relay, [host], 2)
    const kept = host.sim.remember(VIEW, host.shared.farThings).things.filter((thing) => thing.id === id)
    expect(kept).toHaveLength(1)
    // It falls from the backpack, and may roll a little down the bank.
    expect(Math.hypot(kept[0]!.position.x - leftX, kept[0]!.position.z - leftZ)).toBeLessThan(3)
    // It lies there to be picked up, and not only in the book.
    expect(host.sim.physics.items.has(id)).toBe(true)
  }, 120_000)
})
