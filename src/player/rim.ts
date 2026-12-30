import type { Vec3 } from '../core/math'
import { hasWall, intoRock, isNearCanyon, rimAt, sideOf } from '../world/canyon'
import { DEEPEST_STEP, type Edge } from './brink'

/** The middle of the body gets this far beyond the line where a wall begins to fall, metres: far enough to look down, and the ground still carries there. */
const BEYOND = 0.1
/** Whoever is further out than that already is on the wall, and nothing holds them. */
const SLACK = 0.06
/** Below a wall the body keeps so far from its foot, metres: the rock stands out here and there, and nobody should look into it. */
const KEEPS_OFF = 0.42
/** Clefts in a wall are too narrow for a body: up to so far to both sides of it nothing may stand out, metres. */
const SHOULDERS = 0.38
/** The rim winds: its direction is measured across this much of it, metres. */
const ACROSS = 0.08
const TINY = 1e-5

/** The metres that are left to an edge at some place, and whether it counts so far along the stream. */
interface Line { room(x: number, z: number): number; counts(x: number): boolean }

const edgeAlong = ({ x, z }: Vec3, { room, counts }: Line): Edge => {
  const here = room(x, z)
  return {
    isCrossedBy: (dx, dz) => {
      const there = room(x + dx, z + dz)
      return there < -TINY && there < here - TINY && counts(x + dx)
    },
    along: (dx, dz) => {
      const [gx, gz] = [(room(x + ACROSS, z) - room(x - ACROSS, z)) / (2 * ACROSS), (room(x, z + ACROSS) - room(x, z - ACROSS)) / (2 * ACROSS)]
      const steep = gx * gx + gz * gz
      const share = (dz * gx - dx * gz) / steep
      const [ax, az] = [-gz * share, gx * share]
      // Around a pillar the straight way leads a little over the edge.
      const missing = Math.max(0, Math.min(here, 0) - room(x + ax, z + az)) / steep
      return [[ax + gx * missing, az + gz * missing]]
    },
  }
}

/**
 * The edge of the canyon beside somebody above it or on a ledge of its walls, or the foot of the wall beside somebody below. Worked out from
 * its shape, because its walls are ground like all other. A ledge may end nowhere: a jump leads down from it, or somebody could be caught
 * there. From the top nobody jumps.
 */
export const rimAround = (feet: Vec3, isGrounded: boolean): Edge | null => {
  const { x, z } = feet
  if (!isNearCanyon(x)) return null
  const side = sideOf(x, z)
  if (intoRock(x, z) < 0) {
    const room = (px: number, pz: number): number => -KEEPS_OFF - Math.max(intoRock(px, pz), intoRock(px - SHOULDERS, pz), intoRock(px + SHOULDERS, pz))
    return edgeAlong(feet, { room, counts: (px) => hasWall(px, side) })
  }
  const above = (isLedge: boolean): Line => ({
    room: (px, pz) => intoRock(px, pz) - rimAt(px, side, isLedge).from + BEYOND,
    counts: (px) => rimAt(px, side, isLedge).drop > DEEPEST_STEP,
  })
  if (above(false).room(x, z) >= -SLACK) return edgeAlong(feet, above(false))
  return isGrounded && above(true).room(x, z) >= -SLACK ? edgeAlong(feet, above(true)) : null
}
