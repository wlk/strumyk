import { add, normalize, scale, sub, vec3, type Vec3 } from '../core/math'
import { aheadOf, rightOf } from './head'

/** Height of whatever carries somebody at a place, or null where it is far below. */
export type HeightAt = (x: number, z: number) => number | null
/** An edge that somebody stands on: a point of it, and the direction in which it goes down. */
export interface Ledge { readonly at: Vec3; readonly out: Vec3 }

/** What is this far below the feet is over the edge, metres. */
const DROP = 0.2
/** So far before the edge the floor is no further below the feet than this, or it is a slope and has no edge: metres. */
const FLOOR = { before: 0.1, below: 0.1 } as const
/** The way to an edge: it is looked for every few centimetres, no further than this, and then narrowed down so many times. Metres. */
const WAY = { every: 0.08, most: 0.8, halvings: 4 } as const
/** The edge is looked for in three places, so far apart, and is straight if the middle one is no further off than this: metres. */
const LINE = { apart: 0.15, off: 0.09 } as const
/** Nobody sits down on an edge that runs more askew than this to where they look, radians. */
const ASKEW = 0.8
/**
 * The poles of a deck are round, with gaps between them that a ray falls through. Three places around the one that is meant do not all lie in
 * one gap: metres.
 */
const AROUND = ([0, 1, 2] as const).map((n) => [0.03 * Math.cos((n * 2 * Math.PI) / 3 + 0.4), 0.03 * Math.sin((n * 2 * Math.PI) / 3 + 0.4)] as const)

/** Something for each of the places that tell how high a floor is there, whatever its gaps. */
export const aroundPlace = <T>({ x, z }: Pick<Vec3, 'x' | 'z'>, look: (x: number, z: number) => T): readonly T[] => AROUND.map(([dx, dz]) => look(x + dx, z + dz))

/** The edge ahead of somebody who stands there and looks this way, or null. */
export const ledgeAhead = (heightAt: HeightAt, feet: Vec3, yaw: number): Ledge | null => {
  const [ahead, right] = [aheadOf(yaw), rightOf(yaw)]
  // The first place that is high enough settles it: on a floor that is nearly always the first one of all.
  const isBelow = (x: number, z: number, by: number): boolean => AROUND.every(([dx, dz]) => (heightAt(x + dx, z + dz) ?? -Infinity) < feet.y - by)
  const distanceAt = (aside: number): number | null => {
    const from = add(feet, scale(right, aside))
    const isOverAt = (far: number, by: number = DROP): boolean => isBelow(from.x + ahead.x * far, from.z + ahead.z * far, by)
    if (isOverAt(0)) return null
    let over: number = WAY.every
    while (!isOverAt(over)) if ((over += WAY.every) > WAY.most) return null
    let firm = over - WAY.every
    for (let n = 0; n < WAY.halvings; n++) {
      const middle = (firm + over) / 2
      if (isOverAt(middle)) over = middle
      else firm = middle
    }
    return isOverAt(Math.max(0, firm - FLOOR.before), FLOOR.below) ? null : firm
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
