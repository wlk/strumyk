import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { footingAround } from '../src/player/footing'
import { DEEPEST_STEP } from '../src/player/brink'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { daylightAt } from '../src/world/daylight'
import { Ground } from '../src/world/ground'
import { createLayout } from '../src/world/layout'
import { FALLEN_TREE } from '../src/world/ruins'
import { localOf, placeIn, TOWER, type Place } from '../src/world/site'
import { zAt } from '../src/world/stream'
import { SITE_LEVEL } from '../src/world/terrain'
import { trunkPieces } from '../src/world/treeShapes'
import { addEditableGround } from './streamScene'

const layout = createLayout()
let world: PhysicsWorld
let ground: Ground

beforeAll(async () => {
  await loadRapier()
  world = new PhysicsWorld()
  ground = new Ground({ minX: 82, maxX: 114 })
  addEditableGround(world, ground)
  world.addRuins(layout.ruins.solids)
  for (const tree of layout.trees.filter((t) => t.x > 82 && t.x < 114 && t.z > -2 && t.z < 20)) {
    for (const { a, b, radius } of trunkPieces(tree)) world.addCapsule(a, b, radius, { type: 'tree', id: tree.id })
  }
  for (const { solid, nodes } of layout.wood.filter(({ nodes: [first] }) => first!.x > 80 && first!.x < 114)) {
    if (solid) nodes.slice(1).forEach((b, i) => world.addCapsule(nodes[i]!, b, (nodes[i]!.r + b.r) / 2, { type: 'wood' }))
  }
  world.step()
})

const newPlayer = (x: number, z: number): Player => new Player(world, x, z, (px, pz) => ground.heightAt(px, pz))

/** Walks from place to place like somebody who only holds W and turns the head. */
const walkTo = (player: Player, [x, z]: readonly [number, number], { seconds = 12, near = 0.25, how = IDLE } = {}): boolean => {
  for (let t = 0; t < seconds; t += STEP) {
    const { feet } = player
    if (Math.hypot(x - feet.x, z - feet.z) < near) return true
    player.step({ ...how, forward: 1, yaw: Math.atan2(feet.x - x, feet.z - z) }, STEP)
    world.step()
  }
  return false
}
const follow = (player: Player, places: readonly Place[]): void => {
  for (const [a, b] of places) expect(walkTo(player, placeIn(TOWER, a, b)), `stuck on the way to ${a}, ${b} at ${localOf(TOWER, player.feet.x, player.feet.z)}, ${player.feet.y}`).toBe(true)
}

const { door, floors, inner } = TOWER
const lane = inner - TOWER.stairs / 2
const TO_THE_DOOR = [[door, -4.5], [door, -1.6]] as const
const FIRST_FLIGHT = [[-1.95, 0.6], [-1.95, lane], [lane, lane]] as const
const SECOND_FLIGHT = [[lane, -lane]] as const

describe('walking in the tower', () => {
  it('leads from the stream through the door and up two flights of stairs to the top', () => {
    const player = newPlayer(88.5, zAt(88.5, 3.5))
    follow(player, TO_THE_DOOR)
    expect(player.feet.y).toBeCloseTo(SITE_LEVEL, 1)
    follow(player, FIRST_FLIGHT)
    expect(player.feet.y - SITE_LEVEL).toBeCloseTo(floors[1], 1)
    follow(player, SECOND_FLIGHT)
    expect(player.feet.y - SITE_LEVEL).toBeCloseTo(floors[2], 1)
    // The rest of the floor carries somebody who stands still.
    follow(player, [[0.9, -lane]])
    for (let t = 0; t < 2; t += STEP) { player.step(IDLE, STEP); world.step() }
    expect(player.feet.y - SITE_LEVEL).toBeCloseTo(floors[2], 1)
    expect(daylightAt(player.eye())).toBeGreaterThan(0.95)
  })

  it('puts the boots on the steps, and not on the slope that carries the player', () => {
    const player = newPlayer(...placeIn(TOWER, -1.95, 0.6))
    follow(player, [[-1.95, lane], [0, lane]])
    const footing = footingAround(world, player.feet)
    const rise = floors[1] / 13
    for (let a = -0.3; a <= 0.3; a += 0.05) {
      const steps = (footing(...placeIn(TOWER, a, lane))! - SITE_LEVEL) / rise
      expect(Math.abs(steps - Math.round(steps)), `at ${a}: ${steps} steps up`).toBeLessThan(0.02)
    }
  })

  it('steps that are too high for a foot are in its way: it does not go for what lies below them', () => {
    const player = newPlayer(...placeIn(TOWER, -1.95, 0.6))
    let seen = 0
    for (const [flight, along] of [[[[-1.95, lane], [lane - 0.3, lane]], 0], [[[lane, lane], [lane, 0]], 1]] as const) for (const [a, b] of flight) {
      const goal = placeIn(TOWER, a, b)
      for (let t = 0; t < 12 && Math.hypot(goal[0] - player.feet.x, goal[1] - player.feet.z) > 0.25; t += 0.1) {
        walkTo(player, goal, { seconds: 0.1 })
        const [here, footing] = [localOf(TOWER, player.feet.x, player.feet.z), footingAround(world, player.feet)]
        for (let ahead = 0; ahead < 1.2; ahead += 0.05) {
          const place = along === 0 ? [here[0] + ahead, lane] as const : [lane, here[1] - ahead] as const
          if (Math.max(...place.map(Math.abs)) > inner - 0.05) continue
          const [x, z] = placeIn(TOWER, ...place)
          const [height, top] = [footing(x, z), world.castRay({ x, y: player.feet.y + 0.75, z }, { x: 0, y: -1, z: 0 }, 3)!.point.y]
          // No foot gets past a place where it has no room, not even below the open flight.
          if (height === null) { seen++; break }
          expect(height, `${place}, feet at ${player.feet.y - SITE_LEVEL}`).toBeCloseTo(top, 2)
        }
      }
    }
    expect(seen).toBeGreaterThan(20)
  })

  it('leads back down as well', () => {
    const player = newPlayer(...placeIn(TOWER, door, -1.6))
    follow(player, [...FIRST_FLIGHT, ...SECOND_FLIGHT, [lane, lane], [-1.95, lane], [-1.95, 0.6], [door, -1.6], [door, -4.5]])
    expect(player.feet.y).toBeCloseTo(ground.heightAt(player.feet.x, player.feet.z), 1)
  })

  it('lets nobody get stuck on the stairs, however slow or fast', () => {
    for (const how of [{ ...IDLE, crouch: true }, { ...IDLE, slow: true }, { ...IDLE, run: true }]) for (const aside of [-0.12, 0, 0.12]) {
      const player = newPlayer(...placeIn(TOWER, -1.95, 0.6))
      const ways: readonly Place[] = [[-1.95, lane + aside], [lane + aside, lane], [lane + aside, -lane], [lane + aside, lane], [-1.95, lane + aside]]
      for (const [a, b] of ways) expect(walkTo(player, placeIn(TOWER, a, b), { how }), `${JSON.stringify(how)}, ${aside}: to ${a}, ${b}`).toBe(true)
    }
  })

  it('has a first floor that carries, with a hole that nobody falls through', () => {
    const player = newPlayer(...placeIn(TOWER, door, -1.6))
    follow(player, [...FIRST_FLIGHT, [0.7, 0.9], [0.7, -1.9]])
    expect(player.feet.y - SITE_LEVEL).toBeCloseTo(floors[1], 1)
    walkTo(player, placeIn(TOWER, -0.8, -0.1), { seconds: 4 })
    for (let t = 0; t < 1.5; t += STEP) { player.step(IDLE, STEP); world.step() }
    expect(player.feet.y - SITE_LEVEL).toBeCloseTo(floors[1], 1)
  })

  it('has walls that hold', () => {
    const ways: readonly (readonly [from: Place, to: Place])[] = [[[5, 0], [0, 0]], [[-5, -1], [0, -1]], [[1, -5], [1, 0]], [[0, 5], [0, 0]]]
    for (const [from, to] of ways) {
      const player = newPlayer(...placeIn(TOWER, ...from))
      expect(walkTo(player, placeIn(TOWER, ...to), { seconds: 5 })).toBe(false)
      const [a, b] = localOf(TOWER, player.feet.x, player.feet.z)
      expect(Math.max(Math.abs(a), Math.abs(b))).toBeGreaterThan(inner + TOWER.wall)
    }
  })
})

describe('the edges of the tower', () => {
  const WAYS_OF_GOING: readonly MoveIntent[] = [IDLE, { ...IDLE, run: true }, { ...IDLE, jump: true }, { ...IDLE, run: true, jump: true }, { ...IDLE, crouch: true }]
  /** Somebody who stands in the tower, so high above the ground. */
  const standingAt = ([a, b]: Place, height: number): Player => {
    const player = newPlayer(...placeIn(TOWER, a, b))
    const [x, z] = placeIn(TOWER, a, b)
    player.resume(vec3(x, SITE_LEVEL + height, z), false)
    for (let t = 0; t < 0.5; t += STEP) { player.step(IDLE, STEP); world.step() }
    return player
  }
  /** Keeps going toward a place for a while, and tells where that ended and how deep the deepest fall on the way was, metres. */
  const pressOn = (player: Player, [a, b]: Place, how: MoveIntent, seconds = 5): { readonly fell: number; readonly lowest: number; readonly at: Place } => {
    const [x, z] = placeIn(TOWER, a, b)
    let [fell, lowest, from] = [0, Infinity, player.feet.y]
    for (let t = 0; t < seconds; t += STEP) {
      player.step({ ...how, forward: 1, yaw: Math.atan2(player.feet.x - x, player.feet.z - z) }, STEP)
      world.step()
      fell = Math.max(fell, from - player.feet.y)
      lowest = Math.min(lowest, player.feet.y - SITE_LEVEL)
      if (player.isGrounded) from = player.feet.y
    }
    return { fell, lowest, at: localOf(TOWER, player.feet.x, player.feet.z) }
  }
  const told = (how: MoveIntent, way: Place, at: Place): string => `${Object.entries(how).filter(([, on]) => on === true).map(([name]) => name).join(' and ') || 'walking'} toward ${way}, ended at ${at}`

  it('lets nobody walk, run or jump off the top: not over the low walls, and not off the planks', () => {
    // Straight out toward the stream and the pond, and off the ends of the planks: there is no other way to go on.
    const dead: readonly (readonly [from: Place, to: Place])[] = [[[lane, -lane], [lane, -9]], [[lane, -lane], [9, -lane]], [[0.9, -lane], [-4, -lane]], [[0.9, -lane], [0.9, 4]]]
    for (const how of WAYS_OF_GOING) for (const [from, way] of dead) {
      const { lowest, at } = pressOn(standingAt(from, floors[2] + 0.1), way, how)
      expect(lowest, told(how, way, at)).toBeGreaterThan(floors[2] - 0.1)
    }
    // Across the corners the body goes on along the edge, wherever that leads: but never down more than a step at once.
    for (const how of WAYS_OF_GOING) for (const way of [[9, -9], [-4, 4], [-9, -9], [9, 9]] as const) {
      const { fell, at } = pressOn(standingAt([lane, -lane], floors[2] + 0.1), way, how, 8)
      expect(fell, told(how, way, at)).toBeLessThan(DEEPEST_STEP)
    }
  })

  it('lets nobody down from the first floor: not into the hole, not into the stairwell and not over the broken wall', () => {
    for (const how of WAYS_OF_GOING) for (const way of [[-0.8, -0.1], [-1.9, 2.2], [-1, 2.2], [-9, 0.3]] as const) {
      const { fell, lowest, at } = pressOn(standingAt([0.7, -1.6], floors[1] + 0.1), way, how)
      expect(fell, told(how, way, at)).toBeLessThan(DEEPEST_STEP)
      // The broken wall is lower than the floor: one can step down onto it, but no further.
      expect(lowest, told(how, way, at)).toBeGreaterThan(floors[1] - 0.5)
    }
  })

  it('holds on the open side of the stairs where they are high, and lets one step off where they are low', () => {
    for (const how of WAYS_OF_GOING) {
      // Halfway up the second flight: the feet come down on it from the height of the top.
      const high = standingAt([lane, -0.4], floors[2])
      const before = high.feet.y - SITE_LEVEL
      expect(before - floors[1]).toBeGreaterThan(DEEPEST_STEP + 0.3)
      expect(before).toBeLessThan(floors[2] - 0.5)
      const { lowest, at } = pressOn(high, [-2, -0.4], how, 3)
      expect(lowest, told(how, [-2, -0.4], at)).toBeGreaterThan(before - 0.1)
      expect(at[0], told(how, [-2, -0.4], at)).toBeGreaterThan(inner - TOWER.stairs)
    }
    const low = standingAt([lane, 0.9], floors[1] + DEEPEST_STEP)
    expect(low.feet.y - SITE_LEVEL - floors[1]).toBeGreaterThan(0.3)
    expect(walkTo(low, placeIn(TOWER, 0, 0.9), { seconds: 3 })).toBe(true)
    for (let t = 0; t < 0.5; t += STEP) { low.step(IDLE, STEP); world.step() }
    expect(low.feet.y - SITE_LEVEL).toBeCloseTo(floors[1], 1)
  })

  it('lets everybody back from the very rim, however slowly they go and wherever exactly they stand', () => {
    // The planks of the top end at about a = 0.25. Every few millimetres around the place where a boot just loses its hold.
    const starts = Array.from({ length: 56 }, (_, n) => 0.29 + n * 0.004)
    for (const how of [IDLE, { ...IDLE, crouch: true }, { ...IDLE, slow: true }]) for (const a of starts) {
      const player = standingAt([a, -lane], floors[2] + 0.1)
      const [from] = localOf(TOWER, player.feet.x, player.feet.z)
      const { at, lowest } = pressOn(player, [1.1, -lane], how, 1.5)
      expect(lowest, told(how, [1.1, -lane], at)).toBeGreaterThan(floors[2] - 0.1)
      expect(at[0] - from, `from ${from.toFixed(3)}, ${told(how, [1.1, -lane], at)}`).toBeGreaterThan(0.2)
    }
  })

  it('still lets one down from the first floor onto the stairs where that is a step and no fall', () => {
    const player = standingAt([0.7, 0.9], floors[1] + 0.1)
    expect(walkTo(player, placeIn(TOWER, 0.9, lane), { seconds: 3 })).toBe(true)
    for (let t = 0; t < 0.5; t += STEP) { player.step(IDLE, STEP); world.step() }
    const down = floors[1] - (player.feet.y - SITE_LEVEL)
    expect(down).toBeGreaterThan(0.3)
    expect(down).toBeLessThan(DEEPEST_STEP)
  })

  it('does not hold on to somebody who walks along an edge: the body goes on along it', () => {
    for (const how of [IDLE, { ...IDLE, run: true }]) {
      // Across the first floor into the stairwell, where it is deep: along its edge to where the stairs are a step below.
      const player = standingAt([-1.9, 0.6], floors[1] + 0.1)
      let [fell, from] = [0, player.feet.y]
      const [x, z] = placeIn(TOWER, lane, lane)
      for (let t = 0; t < 8 && Math.hypot(x - player.feet.x, z - player.feet.z) > 0.25; t += STEP) {
        player.step({ ...how, forward: 1, yaw: Math.atan2(player.feet.x - x, player.feet.z - z) }, STEP)
        world.step()
        fell = Math.max(fell, from - player.feet.y)
        if (player.isGrounded) from = player.feet.y
      }
      expect(Math.hypot(x - player.feet.x, z - player.feet.z), told(how, [lane, lane], localOf(TOWER, player.feet.x, player.feet.z))).toBeLessThan(0.3)
      expect(fell).toBeLessThan(DEEPEST_STEP)
    }
  })

  it('leaves everybody free who is no higher up than a step', () => {
    // On the lowest steps of the first flight nothing holds: one steps off to the side as before.
    const player = standingAt([-0.9, lane], 1)
    const before = player.feet.y - SITE_LEVEL
    expect(before).toBeGreaterThan(0.4)
    expect(before).toBeLessThan(0.9)
    expect(walkTo(player, placeIn(TOWER, -0.9, 0.6), { seconds: 3 })).toBe(true)
    for (let t = 0; t < 0.5; t += STEP) { player.step(IDLE, STEP); world.step() }
    expect(player.feet.y - SITE_LEVEL).toBeLessThan(0.1)
  })
})

describe('the fallen tree', () => {
  it('is a second way in: up to the first floor, and out again', () => {
    const { root, tip } = FALLEN_TREE
    const player = newPlayer(...placeIn(TOWER, root[0] - 0.9, root[1] - 0.55))
    follow(player, [root, tip, [-1.9, 1]])
    expect(player.feet.y - SITE_LEVEL).toBeGreaterThan(TOWER.floors[1] - 0.1)
    follow(player, [tip, root])
    expect(player.feet.y - SITE_LEVEL).toBeLessThan(0.8)
  })

  it('is no part of the tower: whoever loses the balance on it falls off', () => {
    const { root, tip } = FALLEN_TREE
    const player = newPlayer(...placeIn(TOWER, root[0] - 0.9, root[1] - 0.55))
    // Up to where it is three steps high, outside the walls, and then to the side.
    const high: Place = [root[0] + (tip[0] - root[0]) * 0.8, root[1] + (tip[1] - root[1]) * 0.8]
    follow(player, [root, high])
    expect(player.feet.y - SITE_LEVEL).toBeGreaterThan(DEEPEST_STEP + 0.5)
    walkTo(player, placeIn(TOWER, high[0] + 1.5, high[1] - 2.6), { seconds: 3 })
    expect(player.feet.y - SITE_LEVEL).toBeLessThan(0.5)
  })
})

describe('the first flight', () => {
  it('is massive: nobody walks through its side', () => {
    for (const a of [-0.2, 0.6, 1.3]) {
      const player = newPlayer(...placeIn(TOWER, a, 0.2))
      expect(walkTo(player, placeIn(TOWER, a, inner - 0.2), { seconds: 3 })).toBe(false)
      expect(localOf(TOWER, player.feet.x, player.feet.z)[1]).toBeLessThan(inner - TOWER.stairs)
      expect(player.feet.y - SITE_LEVEL).toBeLessThan(0.3)
    }
  })

  it('carries somebody who stands still in the middle of it', () => {
    const player = newPlayer(...placeIn(TOWER, door, -1.6))
    follow(player, [[-1.95, 0.6], [-1.95, lane], [0, lane]])
    for (let t = 0; t < 0.5; t += STEP) { player.step(IDLE, STEP); world.step() }
    const { feet } = player
    for (let t = 0; t < 3; t += STEP) { player.step(IDLE, STEP); world.step() }
    expect(Math.hypot(player.feet.x - feet.x, player.feet.y - feet.y, player.feet.z - feet.z)).toBeLessThan(0.01)
  })

  it('lets a stone lie on its steps', () => {
    const [x, z] = placeIn(TOWER, 0.12, lane)
    const stone = world.addItem({ id: 1, kind: 'rock', variant: 0, scale: 0.7 }, { x, y: SITE_LEVEL + 2.2, z }, { x: 0, y: 0, z: 0, w: 1 })
    for (let t = 0; t < 4; t += STEP) world.step()
    expect(stone.body.translation().y).toBeGreaterThan(SITE_LEVEL + 0.1)
    expect(Math.hypot(stone.body.linvel().x, stone.body.linvel().z)).toBeLessThan(0.05)
  })
})
