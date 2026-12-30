import { beforeAll, describe, expect, it } from 'vitest'
import { add, distance, levelDistance, normalize, quatFromYaw, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { between, createRandom } from '../src/core/random'
import { cameraOn, SpotSearch } from '../src/game/lookout/spot'
import { gazeOf } from '../src/game/ownPosture'
import { Memory } from '../src/game/systems/memory'
import { FILTER } from '../src/physics/physicsWorld'
import { roomFor } from '../src/player/climb'
import { aheadOf } from '../src/player/head'
import { findSeat } from '../src/player/seats'
import { kindsOfPlants } from '../src/render/groundCover'
import { scatter, type Place } from '../src/render/plants'
import { FEEDER, HIDE, TRAY } from '../src/world/feeder'
import { besideFeeder } from '../src/world/feeder/place'
import { TO_BENCH, TO_FEEDER, WAY_UP, wornAtFeeder } from '../src/world/feeder/trail'
import { limitToRange } from '../src/world/land/range'
import { createLayout } from '../src/world/layout'
import { START } from '../src/world/places'
import { localOf, placeIn, type Frame, type Spot } from '../src/world/site'
import { wornAt } from '../src/world/spots/path'
import { streamDistance, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { seatSession, type SeatSession } from './seatSession'

const layout = createLayout()
const [WIDTH, UPRIGHT] = [0.27, { radius: 0.27, half: 0.6 }]
const beginning = { x: START.x, z: zAt(START.x, START.distance) }

/** Metres from the rectangle of the tray, 0 inside. */
const fromTray = (x: number, z: number): number => {
  const [a, b] = localOf(FEEDER, x, z)
  return Math.hypot(Math.max(0, Math.abs(a) - TRAY.halfA), Math.max(0, Math.abs(b) - TRAY.halfB))
}
/** Above the hay in the middle of the tray, and at its corners. */
const inTray = (a: number, b: number, up = 0.12): Vec3 => {
  const [x, z] = placeIn(FEEDER, a * TRAY.halfA, b * TRAY.halfB)
  return vec3(x, terrainHeight(FEEDER.x, FEEDER.z) + TRAY.rim + up, z)
}
/** Places on a grid in the axes of a frame. */
const gridOn = (frame: Frame, reach: number, step: number): readonly Spot[] => {
  const n = Math.round(reach / step)
  const at = Array.from({ length: 2 * n + 1 }, (_, i) => (i - n) * step)
  return at.flatMap((a) => at.map((b) => placeIn(frame, a, b)))
}

describe('the place of the feeder', () => {
  it('is on the land far from the stream, and not far from where the walk begins', () => {
    const away = Math.abs(streamDistance(FEEDER.x, FEEDER.z))
    expect(away).toBeGreaterThan(35)
    expect(away).toBeLessThan(70)
    expect(levelDistance(FEEDER, beginning)).toBeLessThan(50)
    expect(levelDistance(FEEDER, HIDE)).toBeGreaterThan(15)
    expect(levelDistance(FEEDER, HIDE)).toBeLessThan(24)
    // Also on the far side of it people can stand.
    for (const [x, z] of gridOn(FEEDER, 2, 1)) expect(levelDistance(limitToRange(x, z), { x, z })).toBeLessThan(0.01)
  })

  it('was free: nothing that grew or lay there is in the feeder or in the hide', () => {
    const built = new Set(layout.feeder.wood)
    const others = [
      ...layout.trees.map(({ x, z }) => ({ x, z, what: 'tree' })), ...layout.items.map(({ x, z, kind }) => ({ x, z, what: kind })), ...layout.boulders.map(({ x, z }) => ({ x, z, what: 'boulder' })),
      ...layout.wood.filter((piece) => !built.has(piece)).flatMap(({ nodes }) => nodes.map(({ x, z }) => ({ x, z, what: 'wood' }))),
    ]
    expect(others.filter(({ x, z }) => fromTray(x, z) < 1.2)).toEqual([])
    // Deer have room to stand at the tray.
    expect(others.filter(({ x, z, what }) => (what === 'tree' || what === 'boulder') && fromTray(x, z) < 2)).toEqual([])
    const inHide = ({ x, z }: { readonly x: number; readonly z: number }): boolean => { const [a, b] = localOf(HIDE, x, z); return Math.abs(a) < 1.4 && b > -0.9 && b < 1.25 }
    expect(others.filter(inHide)).toEqual([])
  })

  it('is level where the feeder stands, and along the bench', () => {
    const uneven = (spots: readonly Spot[]): number => { const heights = spots.map(([x, z]) => terrainHeight(x, z)); return Math.max(...heights) - Math.min(...heights) }
    expect(uneven([-1, 0, 1].flatMap((a) => [-0.5, 0, 0.5].map((b) => placeIn(FEEDER, a * 0.9, b))))).toBeLessThan(0.15)
    expect(uneven([-0.9, 0, 0.9].map((a) => placeIn(HIDE, a, 0)))).toBeLessThan(0.1)
  })

  it('has a faint trail that leads to it, and bare ground at the tray', () => {
    for (const [x, z] of [...WAY_UP, ...TO_FEEDER, ...TO_BENCH]) expect(wornAt(x, z), `${x}, ${z}`).toBeGreaterThan(0.5)
    expect(levelDistance({ x: WAY_UP[0]![0], z: WAY_UP[0]![1] }, beginning)).toBeLessThan(3)
    for (const [x, z] of gridOn(FEEDER, 0.8, 0.4)) expect(wornAt(x, z)).toBeGreaterThan(0.8)
    // Elsewhere the ground is as it was.
    for (const [x, z] of [[9.6, -1.5], [20, -20], [-24, -30], [1, -34], [-8, -26]] as const) expect(wornAtFeeder(x, z)).toBe(0)
  })

  it('leaves all small plants beside the trail where they grew before', () => {
    // They take their numbers one after the other from the same row: one that is missing must not change those after it.
    const kind = { ...kindsOfPlants(1)[0]!, accept: () => true }
    const growing = ([x, z]: Spot) => {
      const random = createRandom(5)
      const places = [[x, z, -20] as Place].values()
      const growth = scatter(kind, 60, () => places.next().value ?? [between(random, 20, 30), between(random, -30, -20), -20], random)
      for (;;) {
        const { done, value } = growth.next()
        if (done) return value
      }
    }
    const [onTrail, elsewhere] = [growing(WAY_UP[8]!), growing([25, -25])]
    expect(elsewhere.length).toBe(60)
    expect(onTrail).toEqual(elsewhere.slice(1))
  })
})

const yawTo = (from: { readonly x: number; readonly z: number }, to: { readonly x: number; readonly z: number }): number => Math.atan2(from.x - to.x, from.z - to.z)

describe('the feeder', () => {
  let scene: SeatSession
  beforeAll(async () => { scene = await seatSession() }, 120_000)
  /** Walks from place to place. How many seconds it took, or Infinity for somebody who got stuck. */
  const walk = (way: readonly Spot[], most: number): number => {
    let seconds = 0
    for (const [x, z] of way) while (levelDistance(scene.sim.player.feet, { x, z }) > 0.5) {
      if (seconds > most) return Infinity
      scene.look.yaw = yawTo(scene.sim.player.feet, { x, z })
      scene.go(0.1, { forward: 1 })
      seconds += 0.1
    }
    return seconds
  }

  it('is reached on foot in half a minute, along the trail and without climbing', () => {
    scene.sim.player.teleport(beginning.x, beginning.z)
    const seconds = walk([...WAY_UP, ...TO_FEEDER], 45)
    expect(seconds).toBeLessThan(35)
    expect(fromTray(scene.sim.player.feet.x, scene.sim.player.feet.z)).toBeLessThan(2)
  })

  it('lets nobody through its posts or its tray, from no side', () => {
    const { sim, look, go } = scene
    for (let n = 0; n < 12; n++) {
      const turn = (n / 12) * Math.PI * 2
      sim.player.teleport(FEEDER.x + Math.cos(turn) * 1.9, FEEDER.z + Math.sin(turn) * 1.9)
      look.yaw = yawTo(sim.player.feet, FEEDER)
      go(1.8, { forward: 1 }, () => {
        const { x, y, z } = sim.player.feet
        expect(fromTray(x, z), `from ${turn.toFixed(1)}`).toBeGreaterThan(WIDTH - 0.12)
        expect(y - terrainHeight(x, z), `from ${turn.toFixed(1)}`).toBeLessThan(0.2)
      })
    }
  })

  it('is no bench: nobody can sit down in the hay', () => {
    const { sim } = scene
    for (let n = 0; n < 24; n++) for (const away of [0.35, 0.6, 0.85]) {
      const turn = (n / 24) * Math.PI * 2
      const [x, z] = placeIn(FEEDER, Math.cos(turn) * (TRAY.halfA + away), Math.sin(turn) * (TRAY.halfB + away))
      sim.player.teleport(x, z)
      for (const aside of [-0.5, 0, 0.5]) expect(findSeat(sim.physics, sim.player.feet, yawTo({ x, z }, FEEDER) + aside)).toBeNull()
    }
  })

  it('has a roof that catches what is thrown onto it', () => {
    const { sim, go } = scene
    sim.player.teleport(...placeIn(FEEDER, 0, -4))
    const stones = [-0.6, 0, 0.6].flatMap((a) => [-0.35, 0.35].map((b, n) => {
      const [x, z] = placeIn(FEEDER, a, b)
      return sim.physics.addItem({ id: 900_000 + n + Math.round(a * 10), kind: 'rock', variant: n, scale: 0.8 }, vec3(x, terrainHeight(FEEDER.x, FEEDER.z) + 3, z), quatFromYaw(a))
    }))
    go(3)
    for (const { body } of stones) {
      const { x, y, z } = body.translation()
      const isAbove = y - terrainHeight(FEEDER.x, FEEDER.z) > 1.55
      expect(isAbove || fromTray(x, z) > 0.05, `${localOf(FEEDER, x, z).join()} at ${y - terrainHeight(FEEDER.x, FEEDER.z)}`).toBe(true)
    }
  })
})

describe('a walk from before there was a feeder', () => {
  let scene: SeatSession
  beforeAll(async () => { scene = await seatSession() }, 120_000)

  /** A walk goes on that ended here, on the ground. How far the player gets in whichever direction is free, metres. */
  const goOnAt = (x: number, z: number): number => {
    const { sim, look, go } = scene
    sim.get(Memory).resume({ ...sim.remember({ yaw: 0, pitch: 0 }), player: { x, y: terrainHeight(x, z), z, yaw: 0, pitch: 0, crouching: false } })
    const { feet } = sim.player
    expect(levelDistance(feet, { x, z }), 'not far from where it ended').toBeLessThan(0.95)
    let most = 0
    for (let n = 0; n < 8 && most < 1.2; n++) {
      sim.player.resume(feet, false)
      look.yaw = (n / 8) * Math.PI * 2
      go(1.2, { forward: 1 })
      most = Math.max(most, levelDistance(sim.player.feet, feet))
    }
    return most
  }

  it.each([['the feeder', FEEDER, [-1.1, -0.6, 0, 0.6, 1.1], [-0.65, -0.3, 0, 0.3, 0.65]], ['the hide', HIDE, [-1.3, -0.7, 0, 0.7, 1.3], [-0.6, -0.36, -0.1, 0.1, 0.5]]] as const)('goes on beside %s if it ended where that stands now', (_, frame, as, bs) => {
    for (const a of as) for (const b of bs) expect(goOnAt(...placeIn(frame, a, b)), `${a}, ${b}`).toBeGreaterThan(1.2)
  }, 120_000)

  it('goes on up on the roof of the hide if somebody has climbed there', () => {
    const { sim, go } = scene
    for (const [a, b] of [[0, -0.3], [-0.6, -0.1], [0.5, 0.1]] as const) {
      const [[x, z], level] = [placeIn(HIDE, a, b), terrainHeight(HIDE.x, HIDE.z)]
      sim.player.resume(vec3(x, level + 2.5, z), false)
      go(1)
      const { feet } = sim.player
      expect(feet.y - level, `${a}, ${b}`).toBeGreaterThan(1.6)
      sim.get(Memory).resume(sim.remember({ yaw: 0, pitch: 0 }))
      go(0.5)
      expect(distance(sim.player.feet, feet), `${a}, ${b}`).toBeLessThan(0.1)
    }
  })

  it('goes on exactly where it ended anywhere else, also right in front of the tray and of the bench', () => {
    for (const [x, z] of [placeIn(FEEDER, 0.3, -0.8), placeIn(FEEDER, -1.4, 0), placeIn(HIDE, 0.2, 0.5), placeIn(HIDE, 0, -1), [beginning.x, beginning.z] as const]) expect(besideFeeder(x, z)).toEqual([x, z])
  })
})

describe('the hide', () => {
  let scene: SeatSession
  beforeAll(async () => { scene = await seatSession() }, 120_000)
  const TOWARD = Math.atan2(HIDE.x - FEEDER.x, HIDE.z - FEEDER.z)
  const [LEVEL, BELOW_ROOF] = [terrainHeight(HIDE.x, HIDE.z), 1.5]
  /** Everywhere around it where somebody can stand, on the ground or on the floor. */
  const standing = (): readonly Vec3[] => {
    const { sim } = scene
    sim.teleport(HIDE.x + 3, HIDE.z + 3)
    return gridOn(HIDE, 2.4, 0.2).flatMap(([x, z]) => {
      const below = sim.physics.castRay(vec3(x, LEVEL + BELOW_ROOF, z), vec3(0, -1, 0), 3, FILTER.walk)
      if (!below || below.point.y > LEVEL + 0.6 || (below.owner.type !== 'ground' && below.owner.type !== 'planks')) return []
      sim.player.resume(below.point, false)
      return roomFor(sim.physics, UPRIGHT)(sim.player.feet) ? [sim.player.feet] : []
    })
  }

  it('can be entered from both ends, and nobody gets stuck between bench and screen', () => {
    const { sim, look, go } = scene
    // Straight in, also from right before the end of the bench, and around the end of the wall.
    const ways = [[2.4, 0.5], [1.9, 0.8], [1.6, 0.35], [1.45, 0.6]].map(([a, b]) => [[a!, b!], [0, 0.55]] as const)
    for (const side of [-1, 1]) for (const way of [...ways, [[1.7, -0.9], [1.6, 0.4], [0, 0.55]] as const]) {
      const [[a, b], ...then] = way
      sim.player.teleport(...placeIn(HIDE, side * a, b))
      go(0.3)
      for (const [ta, tb] of then) for (let t = 0; t < 2 && levelDistance(sim.player.feet, at(side * ta, tb)) > 0.2; t += 0.1) {
        look.yaw = yawTo(sim.player.feet, at(side * ta, tb))
        go(0.1, { forward: 1 }, () => expect(sim.player.isCrouching).toBe(false))
      }
      expect(Math.abs(localOf(HIDE, sim.player.feet.x, sim.player.feet.z)[0]), `from ${side * a}, ${b}`).toBeLessThan(0.25)
      // On along the bench without steering.
      look.yaw = yawAlong(side)
      go(2, { forward: 1 })
      expect(localOf(HIDE, sim.player.feet.x, sim.player.feet.z)[0] * side, `out from ${side * a}, ${b}`).toBeLessThan(-1.2)
    }
  })
  const at = (a: number, b: number) => { const [x, z] = placeIn(HIDE, a, b); return { x, z } }
  /** Along the bench, away from the end on this side. */
  const yawAlong = (side: number): number => { const [x, z] = placeIn({ x: 0, z: 0, yaw: HIDE.yaw }, -side, 0); return Math.atan2(-x, -z) }

  it('has a bench: whoever sits down on it, from wherever they came, looks at the feeder', () => {
    const { sim } = scene
    let [found, inside] = [0, 0]
    for (const feet of standing()) {
      const [a, b] = localOf(HIDE, feet.x, feet.z)
      const isInside = Math.abs(a) < 0.9 && b > 0.35 && b < 0.75
      if (isInside) inside++
      const seats = Array.from({ length: 12 }, (_, n) => findSeat(sim.physics, feet, (n / 12) * Math.PI * 2)).filter((seat) => seat !== null)
      // Those who stand in the hide find it whichever way they look, ahead or behind them.
      if (isInside) expect(seats.length, `${a.toFixed(1)}, ${b.toFixed(1)}`).toBeGreaterThan(6)
      for (const seat of seats) {
        found++
        expect(Math.abs(turnBetween(seat.yaw, TOWARD)), `${a.toFixed(1)}, ${b.toFixed(1)}`).toBeLessThan(0.15)
        expect(seat.hangs).toBe(false)
        const [sa, sb] = localOf(HIDE, seat.top.x, seat.top.z)
        expect(Math.abs(sa)).toBeLessThan(0.95)
        expect(Math.abs(sb)).toBeLessThan(0.12)
      }
    }
    expect(inside).toBeGreaterThan(10)
    expect(found).toBeGreaterThan(100)
  })

  it('has nothing between the eyes of a sitter and the tray, over the screen and between the trunks', () => {
    const { sim, sitting, look, go } = scene
    for (const a of [-0.55, 0, 0.55]) {
      sim.player.teleport(...placeIn(HIDE, a, 0.55))
      look.yaw = TOWARD + Math.PI
      go(0.4)
      sitting.switch()
      go(2.5)
      expect(sitting.seat, `at ${a}`).not.toBeNull()
      expect(Math.abs(turnBetween(look.yaw, TOWARD))).toBeLessThan(0.15)
      const eye = sim.player.eye()
      // The screen hides the body: its upper edge is lower than the eyes, and not by much.
      const edge = Math.max(...layout.feeder.solids.map((solid) => (levelDistance(solid.center, HIDE) < 2 ? solid.center.y + solid.half.y : -Infinity)))
      expect(eye.y - edge).toBeGreaterThan(0.12)
      expect(eye.y - edge).toBeLessThan(0.45)
      for (const [ta, tb] of [[0, 0], [-0.8, -0.7], [0.8, -0.7], [-0.8, 0.7], [0.8, 0.7]] as const) {
        const way = sub(inTray(ta, tb), eye)
        const hit = sim.physics.castRay(eye, normalize(way), distance(add(eye, way), eye), FILTER.world)
        // Posts and rim of the feeder itself may be in front of a corner.
        if (hit) expect(fromTray(hit.point.x, hit.point.z), `from ${a} to ${ta}, ${tb}: ${hit.owner.type} at ${hit.distance.toFixed(1)} m`).toBeLessThan(0.3)
      }
      sitting.switch()
      go(1.2)
    }
  })

  it('has a roof: the view does not rise above the forest while somebody watches from here', () => {
    const { sim, sitting, look, go } = scene
    sim.player.teleport(...placeIn(HIDE, 0.1, 0.55))
    look.yaw = TOWARD
    go(0.4)
    sitting.switch()
    go(2.5)
    const { physics, ground, player } = sim
    const search = new SpotSearch({ physics, groundAt: (x, z) => ground.heightAt(x, z) }, { eye: gazeOf(sim, look.yaw, look.pitch).eye, feet: player.feet, yaw: look.yaw, works: [] }, { across: 1.13, up: 0.64 })
    while (!search.isDone) search.step()
    expect(search.found && cameraOn(search.found)).toBeNull()
    sitting.switch()
    go(1)
  })

  it('shows a sitter the animals at the tray: a head there is in the middle of the picture', () => {
    const ahead = aheadOf(TOWARD)
    const to = normalize(sub(inTray(0, 0), vec3(HIDE.x, terrainHeight(HIDE.x, HIDE.z) + 1.36, HIDE.z)))
    expect(ahead.x * to.x + ahead.z * to.z).toBeGreaterThan(0.99)
    expect(Math.abs(to.y)).toBeLessThan(0.1)
  })
})
