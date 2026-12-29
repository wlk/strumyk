import RAPIER from '@dimforge/rapier3d-compat'
import { vec3, type Vec3 } from '../core/math'
import { FILTER, type PhysicsWorld } from '../physics/physicsWorld'
import { isIndoors, TOWER } from '../world/site'
import { SITE_LEVEL } from '../world/terrain'

/** What lies deeper below the feet than this is a fall and no step down, metres. Nobody walks or jumps into one in the tower. */
export const DEEPEST_STEP = 1
/** The middle of the body stays this far from an edge, metres: less than its radius, so the boots still reach the edge. */
const MARGIN = 0.15
/** A boot finds hold this far around: gaps between planks that are narrower than twice this are stepped over, metres. */
const FOOT = 0.15
/**
 * Whoever hangs over an edge already may still go back: only a probe that had hold before counts. But right at an edge the
 * same place has hold in one step and none in the next, and the body would creep on. So "before" is asked this much wider, metres.
 */
const SLACK = 0.03
/**
 * A boot that came into that slack from outside, up the stairs or off the fallen tree, has no hold where it is and would
 * need a step as long as the slack to get any: slow steps never would. It may go wherever hold lies this near ahead, metres.
 */
const BACK = SLACK * 1.5
/** A sill or the next step still counts as ground: the search begins this far above the feet, metres. */
const ABOVE = 0.4
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }
const [COS, SIN] = [Math.cos(TOWER.yaw), Math.sin(TOWER.yaw)]
const beside = (a: number, b: number): readonly [x: number, z: number] => [(a * COS - b * SIN) * (MARGIN + FOOT), (a * SIN + b * COS) * (MARGIN + FOOT)]
/** Below the middle of the body and to its four sides, along the walls: all edges of the tower run along them. */
const PROBES = [[0, 0], beside(1, 0), beside(-1, 0), beside(0, 1), beside(0, -1)] as const

/** Whether a level movement of the body from where it is leads over an edge. */
export type Brink = (dx: number, dz: number) => boolean

/**
 * The edges around somebody in the tower: floors that end, the open side of the stairs, walls that are broken down
 * to a sill. It is no wall: things fly over it, and a step down is still a step. `feet` is where the body is,
 * `hold` where it last stood firmly: a jump is measured from where it began. Null where there is nothing to fall from.
 */
const brinkAround = (world: PhysicsWorld, feet: Vec3, hold: Vec3): Brink | null => {
  if (hold.y < SITE_LEVEL + DEEPEST_STEP || !isIndoors(feet.x, feet.z)) return null
  const [top, bottom] = [Math.max(feet.y, hold.y) + ABOVE, hold.y - DEEPEST_STEP]
  const half = (top - bottom) / 2
  const [foot, wider] = [new RAPIER.Cylinder(half, FOOT), new RAPIER.Cylinder(half, FOOT + SLACK)]
  const carries = (x: number, z: number, reach: RAPIER.Cylinder): boolean => {
    let found = false
    // Floors and walls carry. The sapling that grows up through the hole in the floor does not, nor do the stubs of broken beams.
    world.rapier.intersectionsWithShape(vec3(x, bottom + half, z), LEVEL, reach, (collider) => {
      const { type } = world.ownerOf(collider.handle)
      found = type !== 'tree' && type !== 'wood'
      return !found
    }, undefined, FILTER.walk)
    return found
  }
  const before = PROBES.map(([x, z]) => carries(feet.x + x, feet.z + z, wider))
  // Asked only of boots in the slack, and only once for all the ways that are tried from here.
  const holds: (boolean | undefined)[] = []
  const hasHold = (n: number): boolean => holds[n] ??= carries(feet.x + PROBES[n]![0], feet.z + PROBES[n]![1], foot)
  return (dx, dz) => {
    const far = Math.hypot(dx, dz)
    return PROBES.some(([x, z], n) => {
      if (!before[n] || carries(feet.x + dx + x, feet.z + dz + z, foot)) return false
      if (far === 0 || hasHold(n)) return true
      return !carries(feet.x + x + (dx / far) * BACK, feet.z + z + (dz / far) * BACK, foot)
    })
  }
}

type Movement = readonly [dx: number, dz: number]
/** An edge that nobody goes over by mistake. */
export interface Edge {
  readonly isCrossedBy: Brink
  /** The parts of a level movement that lead along it, the best one first: that is how the body goes on beside it. */
  along(dx: number, dz: number): readonly Movement[]
}

/** The parts of a level movement along the walls of the tower, the bigger one first. */
const alongWalls = (dx: number, dz: number): readonly Movement[] => {
  const [a, b] = [dx * COS + dz * SIN, dz * COS - dx * SIN]
  const [alongA, alongB] = [[a * COS, a * SIN], [-b * SIN, b * COS]] as const
  return Math.abs(a) >= Math.abs(b) ? [alongA, alongB] : [alongB, alongA]
}

/** The edges of the tower around somebody in it. */
export const edgeInTower = (world: PhysicsWorld, feet: Vec3, hold: Vec3): Edge | null => {
  const brink = brinkAround(world, feet, hold)
  return brink && { isCrossedBy: brink, along: alongWalls }
}
