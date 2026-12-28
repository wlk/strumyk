import { lerp } from '../../core/math'
import type { Watcher } from './watcher'

/**
 * What animals make of somebody who has been sitting still for a while: the more `Watcher.stillness`, the less they mind them. For
 * everybody else all of these are exactly 1, so that the same animals come as ever.
 */
const TRUST = {
  /** How close they plan to come, and how close they let somebody be, as shares of the usual distance. */
  near: 0.55, alarm: 0.45,
  /** So many times as many visits. */
  often: 2,
  /** So many places are considered, to find one that is near and can be seen from the seat. */
  looks: 6,
} as const

type Quiet = Pick<Watcher, 'stillness'>

export const nearness = ({ stillness = 0 }: Quiet): number => lerp(1, TRUST.near, stillness)
export const boldness = ({ stillness = 0 }: Quiet): number => lerp(1, TRUST.alarm, stillness)
export const eagerness = ({ stillness = 0 }: Quiet): number => lerp(1, TRUST.often, stillness)
/** How many places or trees are considered. With 1 they take what comes first, as for somebody on the way, who sees another part of the forest a moment later. */
export const choosiness = ({ stillness = 0 }: Quiet): number => Math.round(lerp(1, TRUST.looks, stillness))
