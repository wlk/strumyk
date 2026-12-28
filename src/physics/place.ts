import type { Quat, Vec3 } from '../core/math'

/** Where a thing was found, to tell later whether it has gone from there. */
export interface Place { readonly at: Vec3; readonly turn: Quat }

/** How much a thing may stir without leaving its place: metres, and the sine of half the angle that it turns. */
export interface Leeway { readonly distance: number; readonly turn: number }
/** What stirs no more than this for a while only trembles, or is held by something. */
export const TREMBLING: Leeway = { distance: 0.01, turn: 0.03 }

export const placeOf = ({ body }: { readonly body: { translation(): Vec3; rotation(): Quat } }): Place => ({ at: body.translation(), turn: body.rotation() })

export const hasLeft = ({ at, turn }: Place, now: Vec3, facing: Quat, leeway: Leeway): boolean => {
  if (Math.hypot(now.x - at.x, now.y - at.y, now.z - at.z) > leeway.distance) return true
  const same = turn.x * facing.x + turn.y * facing.y + turn.z * facing.z + turn.w * facing.w
  return 1 - same * same > leeway.turn ** 2
}
