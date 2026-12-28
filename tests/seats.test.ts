import { beforeAll, describe, expect, it } from 'vitest'
import { add, clamp01, dot, length, quatFromAxis, quatFromYaw, scale, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, PhysicsWorld } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { findSeat } from '../src/player/seats'
import { HIPS_ABOVE, type Seat } from '../src/player/sitting'
import { BODY, SHIN, THIGH } from '../src/player/skeleton'
import { sizeOf, type Lump } from '../src/world/daub'
import { corridorWidth, zAt } from '../src/world/stream'
import { EAST, START, walkScene } from './walkScene'

beforeAll(loadRapier)

const WEST = Math.PI / 2
const ACROSS = vec3(0, 0, 1)
interface Lying { readonly top: number; readonly radius?: number; readonly away?: number; readonly along?: Vec3; readonly half?: number }

/** A trunk whose middle is so far ahead of the player, on level ground of height 0. */
const lay = ({ top, radius = 0.18, away = 0.7, along = ACROSS, half = 2 }: Lying) => (world: PhysicsWorld): void => {
  const middle = vec3(START.x + away, top - radius, START.z)
  world.addCapsule(sub(middle, scale(along, half)), add(middle, scale(along, half)), radius, { type: 'wood' })
}
const seatAt = (build: (world: PhysicsWorld) => void, yaw = EAST, groundAt?: (ahead: number) => number): Seat | null => {
  const { world, player } = walkScene({ build, ...(groundAt ? { groundAt } : {}) })
  return findSeat(world, player.feet, yaw)
}
/** From the hips to the ankles. */
const leg = ({ top, boots, yaw }: Seat): number => length(sub(vec3(top.x, top.y + HIPS_ABOVE, top.z), add(boots, add(scale(aheadOf(yaw), -0.05), vec3(0, BODY.ankle, 0)))))

describe('looking for a seat', () => {
  it('finds one on a trunk ahead, with the back to it and the boots on the ground in front', () => {
    const seat = seatAt(lay({ top: 0.45 }))!
    expect(Math.abs(turnBetween(seat.yaw, WEST))).toBeLessThan(0.02)
    expect(seat.top.x - START.x).toBeCloseTo(0.7, 1)
    expect(seat.top.y).toBeCloseTo(0.45, 1)
    expect(seat.hangs).toBe(false)
    expect(seat.boots.y).toBeCloseTo(0, 2)
    expect(seat.item).toBeNull()
    // Heels touch the bark at most.
    expect(0.7 - 0.18 - (seat.boots.x - START.x)).toBeGreaterThan(0.077 + 0.05)
    expect(leg(seat)).toBeLessThan(THIGH + SHIN)
  })

  it('finds the one behind the back as well, but takes the one that can be seen', () => {
    const behind = seatAt(lay({ top: 0.45, away: -0.55 }))!
    expect(Math.abs(turnBetween(behind.yaw, EAST))).toBeLessThan(0.02)
    expect(behind.top.x).toBeLessThan(START.x)
    const both = seatAt((world) => { lay({ top: 0.45, away: -0.55 })(world); lay({ top: 0.4 })(world) })!
    expect(both.top.x).toBeGreaterThan(START.x)
  })

  it('lets the boots hang from a thick trunk, clear of it and of the ground', () => {
    const seat = seatAt(lay({ top: 0.72, radius: 0.36, away: 0.8 }))!
    expect(seat.hangs).toBe(true)
    expect(seat.boots.y).toBeGreaterThan(0.1)
    expect(seat.top.y).toBeGreaterThan(0.66)
    expect(0.8 - 0.36 - (seat.boots.x - START.x)).toBeGreaterThan(0.077 + 0.03)
    expect(leg(seat)).toBeLessThan(THIGH + SHIN)
  })

  it('sits square to a trunk that lies at an angle', () => {
    const along = vec3(Math.sin(0.6), 0, Math.cos(0.6))
    const seat = seatAt(lay({ top: 0.42, along }))!
    expect(dot(aheadOf(seat.yaw), along)).toBeCloseTo(0, 5)
    expect(dot(sub(START, seat.top), aheadOf(seat.yaw))).toBeGreaterThan(0)
  })

  it.each([
    ['level ground', () => {}],
    ['a trunk that is too high', lay({ top: 1.05, radius: 0.3 })],
    ['a trunk that is too low', lay({ top: 0.14, radius: 0.12 })],
    ['a trunk that is too far away', lay({ top: 0.45, away: 1.7 })],
    ['a pole', lay({ top: 0.45, radius: 0.045 })],
    ['a trunk that lies too steep', lay({ top: 0.55, along: vec3(0, Math.sin(0.5), Math.cos(0.5)) })],
    ['a tree', (world: PhysicsWorld) => world.addCapsule(vec3(START.x + 0.7, -1, START.z), vec3(START.x + 0.7, 8, START.z), 0.2, { type: 'tree', id: 1 })],
    ['a trunk with another one right above', (world: PhysicsWorld) => { lay({ top: 0.45 })(world); lay({ top: 1.1, radius: 0.12 })(world) }],
    ['a trunk behind a wall', (world: PhysicsWorld) => {
      lay({ top: 0.45, away: 0.85 })(world)
      world.addRuins([{ center: vec3(START.x + 0.45, 1, START.z), half: vec3(0.05, 1, 2), rotation: quatFromYaw(0), material: 'stone', part: 'wall' }])
    }],
  ])('finds none on %s', (_, build) => { expect(seatAt(build)).toBeNull() })

  it('finds one on stone: a wall, and a boulder with a level top', () => {
    const wall = seatAt((world) => world.addRuins([{ center: vec3(START.x + 0.95, 0.25, START.z), half: vec3(0.4, 0.25, 2), rotation: quatFromYaw(0), material: 'stone', part: 'wall' }]))!
    expect(Math.abs(turnBetween(wall.yaw, WEST))).toBeLessThan(0.02)
    expect(wall.top.y).toBeCloseTo(0.5, 1)
    // On its edge, and not in the middle.
    expect(wall.top.x - (START.x + 0.55)).toBeLessThan(0.3)
    const boulders = Array.from({ length: 6 }, (_, variant) => seatAt((world) => world.addBoulder({ variant, x: START.x + 0.95, y: 0.12, z: START.z, yaw: 0.4, scale: 2.4 })))
    const seats = boulders.filter((seat) => seat !== null)
    expect(seats.length).toBeGreaterThan(2)
    for (const seat of seats) expect(leg(seat)).toBeLessThan(THIGH + SHIN)
  })

  it('takes a stump for what is to be seen of it, and not for its round collider', () => {
    const height = 0.42
    const seat = seatAt((world) => world.addCapsule(vec3(START.x + 0.7, -0.3, START.z), vec3(START.x + 0.7, height, START.z), 0.2, { type: 'wood' }))!
    expect(seat.top.y).toBeCloseTo(height, 2)
    expect(Math.abs(turnBetween(seat.yaw, WEST))).toBeLessThan(0.02)
  })

  it('has no seat where the ground is a leg too far down in front of the foot of a stone', () => {
    // Two steps of stone: somebody on the upper one would have the boots on the lower one, or a good deal deeper beside it.
    const steps = (width: number) => seatAt((world) => world.addRuins([
      { center: vec3(START.x + 1.2, 0.35, START.z), half: vec3(0.5, 0.35, 2), rotation: quatFromYaw(0), material: 'stone', part: 'wall' },
      { center: vec3(START.x + 0.7 - width / 2, 0.1, START.z), half: vec3(width / 2, 0.1, 2), rotation: quatFromYaw(0), material: 'stone', part: 'wall' },
    ]))
    expect(steps(0.6)!.boots.y).toBeCloseTo(0.2, 2)
    for (let width = 0.1; width < 0.6; width += 0.05) {
      const seat = steps(width)
      if (seat) expect(leg(seat), `${width}`).toBeLessThan(THIGH + SHIN)
    }
  })

  it('puts the boots on ice that carries them, and not through it', () => {
    const [thickness, build] = [0.3, lay({ top: 0.75, away: 0.75 })]
    const { world, player } = walkScene({ build })
    const onIce = add(player.feet, vec3(0, thickness, 0))
    const ice = findSeat(world, onIce, EAST, () => player.feet.y + thickness)!
    expect(ice.hangs).toBe(false)
    expect(ice.boots.y).toBeCloseTo(onIce.y, 2)
    // Without it they hang above the bed of the stream.
    expect(findSeat(world, onIce, EAST)!.hangs).toBe(true)
  })

  it('leads nobody out of the forest', () => {
    // Away from the clearings the edge of the forest is as far from the stream everywhere.
    const [x, away] = [120, 0.8]
    /** A trunk along the edge, that much further out than the player, who stands so far inside of it. */
    const seatNear = (inside: number): Seat | null => {
      const world = new PhysicsWorld()
      const z = zAt(x, corridorWidth(x, 1) - inside)
      world.addCapsule(vec3(x - 2, 0.27, z + away), vec3(x + 2, 0.27, z + away), 0.18, { type: 'wood' })
      world.step()
      return findSeat(world, vec3(x, 0, z), Math.PI, () => 0)
    }
    expect(seatNear(1.2)).not.toBeNull()
    expect(seatNear(0)).toBeNull()
  })

  it('goes by the ground below the boots, also on a slope', () => {
    // Down toward the player: seen from there the trunk is a high seat, though it touches the ground.
    const seat = seatAt(lay({ top: 0.62, radius: 0.2, away: 0.75 }), EAST, (ahead) => 0.35 * ahead)
    expect(seat).not.toBeNull()
    expect(seat!.boots.y).toBeLessThan(seat!.top.y - 0.4)
  })
})

describe('loose things', () => {
  const lieAhead = (moving: boolean) => {
    const scene = walkScene()
    const { world, go } = scene
    // The thickest log, 2.6 m long, across the way.
    world.addLying({ id: 5, kind: 'log', variant: 5, scale: 1 }, { position: vec3(START.x + 0.75, 0.16, START.z), rotation: quatFromAxis(vec3(0, 1, 0), Math.PI / 2), awake: false, fast: false })
    const item = world.items.get(5)!
    go(0.1)
    if (moving) item.body.setLinvel(vec3(0.6, 0, 0), true)
    return { ...scene, item }
  }
  it('are seats while they lie still', () => {
    const { world, player } = lieAhead(false)
    const seat = findSeat(world, player.feet, EAST)
    expect(seat?.item).toBe(5)
    expect(seat!.top.y).toBeGreaterThan(0.24)
  })
  it('are seats as well when mud holds them in their place', () => {
    const { world, player, item } = lieAhead(false)
    world.setFast(item, true)
    expect(findSeat(world, player.feet, EAST)?.item).toBe(5)
  })
  it('can be reached over the mud at their foot, but nobody sits down on mud, nor behind a wall of it', () => {
    const lump = (world: PhysicsWorld, ahead: number, up: number, size: Pick<Lump, 'volume'>, z = START.z): void => { world.addMud({ at: vec3(START.x + ahead, up, z), rotation: quatFromYaw(0), ...sizeOf(size) }) }
    const seatBehind = (build: (world: PhysicsWorld) => void): Seat | null => {
      const { world, player, item, go } = lieAhead(false)
      world.setFast(item, true)
      build(world)
      // Rays see what is new after the next step.
      go(0.05)
      return findSeat(world, player.feet, EAST)
    }
    const { top } = seatBehind(() => {})!
    expect(seatBehind((world) => { for (let z = -1.2; z <= 1.2; z += 0.1) for (const ahead of [0.36, 0.48]) lump(world, ahead, 0.01, { volume: 0.004 }, START.z + z) })?.item).toBe(5)
    // Beside a load on top of the log there is room.
    const beside = seatBehind((world) => lump(world, 0.75, top.y + 0.03, { volume: 0.012 }))
    expect(beside?.item).toBe(5)
    expect(Math.abs(beside!.top.z - START.z)).toBeGreaterThan(0.15)
    expect(seatBehind((world) => { for (let z = -1.2; z <= 1.2; z += 0.2) lump(world, 0.75, top.y + 0.03, { volume: 0.012 }, START.z + z) })).toBeNull()
    expect(seatBehind((world) => { for (let z = -1.2; z <= 1.2; z += 0.2) for (const up of [0.1, 0.3, 0.5, 0.7]) lump(world, 0.42, up, { volume: 0.012 }, START.z + z) })).toBeNull()
  })
  it('are none while they move, or while somebody else has them', () => {
    const { world, player } = lieAhead(true)
    expect(findSeat(world, player.feet, EAST)).toBeNull()
    const other = lieAhead(false)
    other.world.setTaken(other.item, 'pulled', 2)
    expect(findSeat(other.world, other.player.feet, EAST)).toBeNull()
  })
})

describe('whatever lies around', () => {
  /** From a point to the bark, metres; negative inside. */
  const toBark = (point: Vec3, a: Vec3, b: Vec3, radius: number): number => {
    const along = sub(b, a)
    return length(sub(point, add(a, scale(along, clamp01(dot(sub(point, a), along) / dot(along, along)))))) - radius
  }
  it('never puts boots into the wood', () => {
    for (let i = 0; i < 24; i++) {
      const [radius, askew, rise] = [0.09 + (i % 6) * 0.05, ((i % 5) - 2) * 0.35, ((i % 3) - 1) * 0.12]
      const top = 0.26 + (i % 8) * 0.065
      const along = vec3(Math.sin(askew) * Math.cos(rise), Math.sin(rise), Math.cos(askew) * Math.cos(rise))
      const middle = vec3(START.x + 0.45 + radius, top - radius, START.z)
      const [a, b] = [sub(middle, scale(along, 2)), add(middle, scale(along, 2))]
      const seat = seatAt((world) => world.addCapsule(a, b, radius, { type: 'wood' }))
      if (!seat) continue
      const heel = add(seat.boots, add(scale(aheadOf(seat.yaw), -0.127), vec3(0, 0.04, 0)))
      expect(toBark(heel, a, b, radius), `trunk ${i}`).toBeGreaterThan(-0.005)
      expect(toBark(seat.top, a, b, radius), `trunk ${i}`).toBeCloseTo(0, 1)
      expect(leg(seat), `trunk ${i}`).toBeLessThan(THIGH + SHIN)
    }
  })
})
