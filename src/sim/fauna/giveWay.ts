import { distance } from '../../core/math'
import { noseOf } from './errands'
import type { Animal, Gait } from './route'

/**
 * Nobody walks through another one: whoever has one in front of it, no further than so many radians aside and closer than so many times the length of
 * both of their noses, waits until there is room. But not for ever: the other one may be busy there. After so many seconds it goes on for a moment.
 */
const ROOM = { noses: 0.7, aside: 0.9, patience: 5, goes: 1.5 } as const
/** In the air and on a trunk nobody can stop and stand. */
const STOPS: ReadonlySet<Gait> = new Set(['walk', 'trot', 'run', 'hop', 'swim'])

/** Whether it can stand still where it is now. A bird that is made to hangs in the air. */
export const canStop = ({ legs: [leg] }: Animal): boolean => leg?.type !== 'move' || STOPS.has(leg.gait)
const isOnItsWay = (animal: Animal): boolean => animal.legs[0]?.type === 'move' && canStop(animal)

const isInFrontOf = ({ position, forward, look, scale }: Animal, other: Animal): boolean => {
  const away = distance(position, other.position)
  if (away >= (noseOf(look) * scale + noseOf(other.look) * other.scale) * ROOM.noses) return false
  const [dx, dz] = [other.position.x - position.x, other.position.z - position.z]
  return dx * forward.x + dz * forward.z > Math.hypot(dx, dz) * Math.cos(ROOM.aside)
}

/** Whether this one waits for the other. Of two that meet the first one goes on: the other one has stopped by then, but wants to go on as well. */
export const givesWay = (animal: Animal, other: Animal): boolean =>
  isOnItsWay(animal) && isInFrontOf(animal, other) && !(animal.id < other.id && isOnItsWay(other) && isInFrontOf(other, animal))

/** Whether somebody who has had another one in front for so many seconds still waits. */
export const isPatient = (seconds: number): boolean => seconds % (ROOM.patience + ROOM.goes) < ROOM.patience
