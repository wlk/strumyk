import { add, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { aheadOf, rightOf } from './head'

/**
 * The top of the floor somebody could stand on at this place, or null where there is none: no top at all, or one that hangs below
 * `floor`. What is lower than that is the space beyond an edge rather than a floor, which is what puts the edge of a footbridge
 * above its bearers and a bank edge where the ground begins to go down.
 */
export type FloorAt = (x: number, z: number, floor: number) => number | null
/** An edge that somebody stands on: a point of it, and the direction in which it goes down. */
export interface Ledge { readonly at: Vec3; readonly out: Vec3 }

/** The floor of a deck a step may still stand on hangs no more than this below the feet, metres. */
const DROP = 0.2
/** So far before the edge the floor may fall this much below the feet and still be an edge: more than this and it is a slope. Metres. */
const FLOOR = { before: 0.1, below: 0.1 } as const
/** The way to an edge: it is looked for every few centimetres, no further than this, and then narrowed down so many times. Metres. */
const WAY = { every: 0.08, most: 0.8, halvings: 4 } as const
/** The edge is looked for in three places, so far apart, and is straight if the middle one is no further off than this: metres. */
const LINE = { apart: 0.15, off: 0.09 } as const
/** Nobody sits down on an edge that runs more askew than this to where they look, radians. */
const ASKEW = 0.8
/**
 * The poles of a deck are round, with gaps between them that a ray falls through. Three places around the one that is meant do not all lie
 * in one gap: metres.
 */
const AROUND = ([0, 1, 2] as const).map((n) => [0.03 * Math.cos((n * 2 * Math.PI) / 3), 0.03 * Math.sin((n * 2 * Math.PI) / 3)] as const)

/** Something for each of the places that tell how high a floor is there, whatever its gaps. */
export const aroundPlace = <T>({ x, z }: Pick<Vec3, 'x' | 'z'>, look: (x: number, z: number) => T): readonly T[] => AROUND.map(([dx, dz]) => look(x + dx, z + dz))

/** The edge ahead of somebody who stands there and looks this way, or null. */
export const ledgeAhead = (floorAt: FloorAt, feet: Vec3, yaw: number): Ledge | null => {
  const [ahead, right] = [aheadOf(yaw), rightOf(yaw)]
  // Whoever stands on a floor finds the first place without one no higher than a step below their feet: a drop, or an edge behind wood.
  const isOver = (far: Vec3, by: number): boolean =>
    AROUND.every(([dx, dz]) => floorAt(far.x + dx, far.z + dz, feet.y - by) === null)
  const distanceAt = (aside: number): number | null => {
    const from = add(feet, scale(right, aside))
    const at = (far: number): Vec3 => add(from, scale(ahead, far))
    if (isOver(at(0), DROP)) return null
    let over: number = WAY.every
    while (!isOver(at(over), DROP)) if ((over += WAY.every) > WAY.most) return null
    let firm = over - WAY.every
    for (let n = 0; n < WAY.halvings; n++) {
      const middle = (firm + over) / 2
      if (isOver(at(middle), DROP)) over = middle
      else firm = middle
    }
    // A step before the firm place the floor must still be nearly as high as the feet: on a slope the firm place lies far down it,
    // where the floor has long since fallen, while a real edge is reached nearly level. A bank that only goes down has no edge to sit on.
    if (isOver(at(Math.max(0, firm - FLOOR.before)), FLOOR.below)) return null
    return firm
  }
  const middle = distanceAt(0)
  if (middle === null) return null
  const [left, other] = [distanceAt(-LINE.apart), distanceAt(LINE.apart)]
  if (left === null || other === null || Math.abs((left + other) / 2 - middle) > LINE.off) return null
  const further = other - left
  if (Math.abs(further) > 2 * LINE.apart * Math.tan(ASKEW)) return null
  const at = add(feet, scale(ahead, middle))
  return { at: vec3(at.x, feet.y, at.z), out: normalize(sub(scale(ahead, 2 * LINE.apart), scale(right, further))) }
}
