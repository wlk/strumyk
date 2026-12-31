import { beforeAll, describe, expect, it } from 'vitest'
import { length, levelDistance, vec3 } from '../src/core/math'
import { Pushing } from '../src/game/systems/pushing'
import { loadRapier, PhysicsWorld, STEP, type Item } from '../src/physics/physicsWorld'
import { IDLE, Player, SPEED, type MoveIntent } from '../src/player/player'
import { MESH } from '../src/world/land/net'
import { fromTop, MOUNTAIN } from '../src/world/land/mountain'
import { BOULDER_RADIUS } from '../src/world/land/room'
import { MOUNTAIN_PATH } from '../src/world/land/trail'
import { createLayout } from '../src/world/layout'
import { bedHeight, zAt } from '../src/world/stream'
import { terrainHeight } from '../src/world/terrain'
import { SPECIES } from '../src/world/treeSkeleton'
import { startSession, type Session } from './session'
import { mountainSlope, thicket } from './sightLines'

beforeAll(loadRapier)

/** Half as wide as somebody who walks, metres. */
const BODY = 0.32

/** The mountain without trees and stones. */
const bareMountain = (): PhysicsWorld => {
  const world = new PhysicsWorld()
  world.addGround(terrainHeight, { minX: -2, maxX: 78, minZ: 0, maxZ: 14 }, 0.2)
  world.addGround(terrainHeight, { minX: -2, maxX: 78, minZ: 13.5, maxZ: 105 }, MESH)
  world.step()
  return world
}

describe('the mountain', () => {
  it('is about thirty metres high, and one sees over the trees at its foot', () => {
    expect(terrainHeight(MOUNTAIN.x, MOUNTAIN.z) - bedHeight(MOUNTAIN.x)).toBeGreaterThan(25)
    expect(terrainHeight(MOUNTAIN.x, MOUNTAIN.z) - bedHeight(MOUNTAIN.x)).toBeLessThan(35)
  })

  it('shows itself to somebody at the stream, through a glade at its foot', () => {
    const [canSee, slope] = [thicket(createLayout().trees.filter(({ x, z }) => x > 0 && x < 80 && z > -8 && z < 66)), mountainSlope()]
    const seenFrom = (x: number): number => {
      const z = zAt(x, 3)
      return slope.filter((place) => canSee(vec3(x, terrainHeight(x, z) + 1.65, z), place)).length / slope.length
    }
    // In the time of leaves. Without the glade it was a tenth.
    expect(Math.max(...[52, 54, 56, 58, 60, 62, 64].map(seenFrom))).toBeGreaterThan(0.3)
  })

  it('can be climbed along the path in a few minutes, without running and without getting stuck', () => {
    const world = bareMountain()
    const player = new Player(world, MOUNTAIN_PATH[0]!.x, MOUNTAIN_PATH[0]!.z)
    let next = 1
    let seconds = 0
    while (next < MOUNTAIN_PATH.length && seconds < 240) {
      const [feet, to] = [player.feet, MOUNTAIN_PATH[next]!]
      if (levelDistance(to, feet) < 0.6) { next++; continue }
      player.step({ ...IDLE, forward: 1, yaw: Math.atan2(feet.x - to.x, feet.z - to.z) }, STEP)
      world.step()
      seconds += STEP
    }
    expect(next).toBe(MOUNTAIN_PATH.length)
    expect(seconds).toBeGreaterThan(40)
    expect(seconds).toBeLessThan(120)
    expect(player.feet.y).toBeGreaterThan(terrainHeight(MOUNTAIN.x, MOUNTAIN.z) - 1.5)
  })

  it('has nothing on its path that would stop somebody', () => {
    const { trees, boulders, wood } = createLayout(7)
    const inTheWay = MOUNTAIN_PATH.flatMap(({ x, z }) => [
      ...trees.filter((tree) => Math.hypot(tree.x - x, tree.z - z) < SPECIES[tree.species]!.radius * tree.scale + BODY).map(({ id }) => `tree ${id}`),
      ...boulders.filter((stone) => Math.hypot(stone.x - x, stone.z - z) < stone.scale * BOULDER_RADIUS + BODY).map((stone) => `boulder at ${stone.x}, ${stone.z}`),
      ...wood.filter(({ solid, nodes }) => solid && nodes.some((node) => Math.hypot(node.x - x, node.z - z) < node.r + BODY)).map(({ nodes }) => `wood at ${nodes[0]!.x}, ${nodes[0]!.z}`),
    ])
    expect([...new Set(inTheWay)]).toEqual([])
  })

  it('can be climbed straight up from every side, with a jump at the edge', () => {
    const world = bareMountain()
    for (let n = 0; n < 16; n++) {
      const turn = (n / 16) * Math.PI * 2
      const player = new Player(world, MOUNTAIN.x + Math.cos(turn) * 16, MOUNTAIN.z + Math.sin(turn) * 16)
      let seconds = 0
      while (fromTop(player.feet.x, player.feet.z) > 5 && seconds < 25) {
        const { x, z } = player.feet
        player.step({ ...IDLE, forward: 1, jump: seconds % 1 < STEP, yaw: Math.atan2(x - MOUNTAIN.x, z - MOUNTAIN.z) }, STEP)
        world.step()
        seconds += STEP
      }
      expect(fromTop(player.feet.x, player.feet.z)).toBeLessThan(5.1)
    }
  })

  it('lets nobody who stood still slide back when they go on straight up, however slow they are', () => {
    const world = bareMountain()
    /** How far somebody gets who begins to walk there, in the time for 4 m on level ground. */
    const wayUp = (turn: number, far: number, how: Partial<MoveIntent>, load: number, pace: number): number => {
      const player = new Player(world, MOUNTAIN.x + Math.cos(turn) * far, MOUNTAIN.z + Math.sin(turn) * far)
      const from = player.feet
      for (let way = 0; way < 4; way += pace * STEP) {
        const { x, z } = player.feet
        player.step({ ...IDLE, ...how, forward: 1, yaw: Math.atan2(x - MOUNTAIN.x, z - MOUNTAIN.z) }, STEP, { waterDepth: 0, load })
        world.step()
      }
      return levelDistance(player.feet, from)
    }
    const { walk, quiet } = SPEED
    const isTooSteep = (turn: number, far: number): boolean => {
      const [a, b] = [far - 0.5, far + 0.5].map((r) => terrainHeight(MOUNTAIN.x + Math.cos(turn) * r, MOUNTAIN.z + Math.sin(turn) * r))
      return a! - b! > Math.tan((42 * Math.PI) / 180)
    }
    const places = [12, 18, 24].flatMap((far) => Array.from({ length: 12 }, (_, n) => ({ far, turn: (n / 12) * Math.PI * 2 })))
    const climbable = places.filter(({ far, turn }) => !isTooSteep(turn, far))
    expect(climbable.length).toBeGreaterThan(places.length * 0.9)
    const WAYS = [['walks', {}, 1, walk], ['sneaks', { slow: true }, 1, quiet], ['crouches', { crouch: true }, 1, quiet], ['carries something', {}, 0.6, walk * 0.6]] as const
    for (const { far, turn } of climbable) for (const [name, how, load, pace] of WAYS) {
      expect(wayUp(turn, far, how, load, pace), `${name} from ${far} m, side ${turn.toFixed(1)}`).toBeGreaterThan(1.3)
    }
  })
})

describe('what lies on the top', () => {
  let session: Session
  beforeAll(async () => {
    session = await startSession({})
    session.sim.teleport(MOUNTAIN.x, MOUNTAIN.z + 0.5)
    session.run(6)
  }, 120_000)

  const awayFrom = ({ x, z }: { readonly x: number; readonly z: number }): number => fromTop(x, z)
  const onTop = (kind: Item['kind']): readonly Item[] => [...session.sim.physics.items.values()].filter((item) => item.kind === kind && awayFrom(item.body.translation()) < 7)
  /** Logs lie across the way. */
  const halfWidth = ({ kind }: Item): number => (kind === 'log' ? 0.8 : 0.2)
  /** Nothing else lies between it and the edge. */
  const isFree = (item: Item): boolean => {
    const { x, z } = item.body.translation()
    const [dx, dz] = [(x - MOUNTAIN.x) / awayFrom({ x, z }), (z - MOUNTAIN.z) / awayFrom({ x, z })]
    return [...onTop('rock'), ...onTop('log')].every((other) => {
      const { x: ox, z: oz } = other.body.translation()
      const [ahead, aside] = [(ox - x) * dx + (oz - z) * dz, Math.abs((ox - x) * dz - (oz - z) * dx)]
      return other === item || ahead < 0 || aside > halfWidth(item) + halfWidth(other)
    })
  }
  const closest = (kind: Item['kind'], mass: number): Item => onTop(kind).filter(isFree).toSorted((a, b) => Math.abs(a.mass - mass) - Math.abs(b.mass - mass))[0]!

  it('stays there until somebody comes: rocks from light to heavy, and logs', () => {
    const { layout, physics } = session.sim
    const spawned = layout.items.filter((item) => awayFrom(item) < 6)
    expect(spawned.filter(({ kind }) => kind === 'rock').length).toBeGreaterThanOrEqual(12)
    expect(spawned.filter(({ kind }) => kind === 'log').length).toBeGreaterThanOrEqual(5)
    for (const { id, kind, x, z } of spawned) {
      const { body } = physics.items.get(id)!
      expect(Math.hypot(body.translation().x - x, body.translation().z - z), `${kind} ${id}`).toBeLessThan(0.8)
      expect(length(body.linvel()), `${kind} ${id}`).toBeLessThan(0.05)
    }
  })

  /** Kick it from the middle of the top over the edge. Returns how many kicks that took, and how far it got. */
  const kickedDown = (item: Item): { readonly kicks: number; readonly far: number; readonly down: number } => {
    const { sim, run } = session
    const from = item.body.translation()
    const [dx, dz] = [(from.x - MOUNTAIN.x) / awayFrom(from), (from.z - MOUNTAIN.z) / awayFrom(from)]
    const yaw = Math.atan2(-dx, -dz)
    let kicks = 0
    while (kicks < 8 && awayFrom(item.body.translation()) < 7.5) {
      const at = item.body.translation()
      sim.teleport(at.x - dx * 0.75, at.z - dz * 0.75)
      run(0.4, { yaw }, -0.7)
      sim.footwork.kick()
      run(1.8, { yaw }, -0.7)
      kicks++
    }
    run(8, { yaw })
    const end = item.body.translation()
    return { kicks, far: levelDistance(end, from), down: from.y - end.y }
  }

  it('rocks go over the edge after a few kicks, light and heavy ones, and most of them roll far down', () => {
    const ways = [4, 7, 11, 19].map((mass) => kickedDown(closest('rock', mass)))
    for (const { kicks, down } of ways) {
      expect(kicks).toBeLessThanOrEqual(5)
      // Trees and boulders stop some of them early.
      expect(down).toBeGreaterThan(3)
    }
    expect(ways.filter(({ far, down }) => far > 15 && down > 8).length).toBeGreaterThanOrEqual(2)
  })

  it('what is too heavy for a kick can be pushed over the edge', () => {
    const { sim, run } = session
    const pushing = sim.get(Pushing)
    const item = closest('rock', 26)
    const from = item.body.translation()
    const [dx, dz] = [(from.x - MOUNTAIN.x) / awayFrom(from), (from.z - MOUNTAIN.z) / awayFrom(from)]
    const yaw = Math.atan2(-dx, -dz)
    sim.teleport(from.x - dx * 0.65, from.z - dz * 0.65)
    run(0.5, { yaw }, -0.7)
    pushing.press('kick')
    for (let seconds = 0; seconds < 12 && awayFrom(item.body.translation()) < 7.2; seconds += 0.5) run(0.5, { yaw }, -0.7)
    pushing.cancel()
    run(8, { yaw })
    expect(from.y - item.body.translation().y).toBeGreaterThan(8)
  })

  it('logs go over the edge as well, and roll until one lies along the slope', () => {
    const ways = [7, 9.7].map((mass) => kickedDown(closest('log', mass)))
    for (const { kicks, down } of ways) {
      expect(kicks).toBeLessThanOrEqual(5)
      expect(down).toBeGreaterThan(1.2)
    }
    expect(Math.max(...ways.map(({ down }) => down))).toBeGreaterThan(4)
  })
})
