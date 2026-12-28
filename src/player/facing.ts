import { clamp, ease, turnBetween } from '../core/math'
import type { Side } from './skeleton'

/**
 * Who walks to the side turns the hips there and looks over the shoulder, instead of crossing the legs with every step. Straight to
 * the side, give or take `hold`, forward and backward are as far from the view: then they walk whichever way needs the shorter turn
 * of the hips, so that whoever goes right and left in turns walks back the way they came. If both turns are as long, give or take
 * `across`, they go on as they did. Radians.
 */
const SIDEWAYS = { limit: Math.PI / 2, hold: 0.2, across: 0.4 } as const
/** Hips turn toward their place this fast, per second. */
const TURN_RATE = 9
/** However far the hips have to turn, as from walking forward to walking backward, they do it no faster than this: radians per second. */
const FASTEST_TURN = 12

/** A turn of the hips that goes toward its end at `TURN_RATE`, and is never faster than `FASTEST_TURN`: radians in `dt` seconds. */
export const turnOf = (off: number, dt: number): number => clamp(off * ease(TURN_RATE, dt), -FASTEST_TURN * dt, FASTEST_TURN * dt)

/**
 * Which way round somebody walks who goes straight to the side, and how far the hips would be turned away from the view by now if
 * no foot held them back: radians to the left.
 */
export interface Facing { readonly backwards: boolean; readonly turned: number }
export const FACING_AHEAD: Facing = Object.freeze({ backwards: false, turned: 0 })

/** Whether somebody walks backward who goes this `way`, radians to the left of the view. `aside`: what holds straight to the side. */
export const isBackwards = (way: number, aside: boolean): boolean => {
  const behind = Math.abs(way) - SIDEWAYS.limit
  return Math.abs(behind) > SIDEWAYS.hold ? behind > 0 : aside
}

/** How far the hips of somebody who walks this `way` are turned away from the view: all the way, so that the legs walk as they always do. */
export const hipsFor = (way: number, backwards: boolean): number => (backwards ? way - Math.sign(way) * Math.PI : way)

const backwardsAside = ({ backwards, turned }: Facing, way: number, ahead: Side): boolean => {
  const turn = turnBetween(turned, way)
  const further = Math.abs(turn) - Math.PI / 2
  if (Math.abs(further) > SIDEWAYS.across) return further > 0
  // Both turns are as long. Whoever walked backwards turns forward if the foot that is ahead on the old way is on its own side then: nothing has to cross.
  return backwards && (ahead === 'right') !== (turn < 0)
}

/**
 * A moment later. `way`: where they walk, radians to the left of the view, or null for somebody who stands: whoever sets off anew
 * walks forward if that is possible. `ahead`: the foot that is ahead on the way.
 */
export const facingOn = (before: Facing, way: number | null, ahead: Side, dt: number): Facing => {
  const backwards = way !== null && isBackwards(way, backwardsAside(before, way, ahead))
  const toward = way === null ? 0 : hipsFor(way, backwards)
  return { backwards, turned: before.turned + turnOf(toward - before.turned, dt) }
}
