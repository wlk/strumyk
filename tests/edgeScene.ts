import { clamp, quatFromYaw, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { STEP, type PhysicsWorld } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { findSeat, type Bank } from '../src/player/seats'
import type { Seat } from '../src/player/sitting'
import { START, walkScene, type Moment } from './walkScene'

/** The poles of a deck as `world/structures.ts` lays them, metres. */
const POLE = { r: 0.049, spacing: 0.1, half: 0.67 } as const
/** Height of a deck above the ground around it, metres. */
export const DECK = 1
/** How fast somebody turns to look away from the seat, radians per second. */
const TURN = 3.5

/** Round poles side by side, with their top at `DECK`. They lie along z, and the last one is so far ahead of where the player begins. */
export const deck = (ahead: number, across = false) => (world: PhysicsWorld): void => {
  for (let n = 0; n < 25; n++) {
    const off = ahead - POLE.r - n * POLE.spacing
    const [a, b] = across
      ? [vec3(START.x + ahead - 2 * POLE.half, DECK - POLE.r, START.z + n * POLE.spacing - 1.2), vec3(START.x + ahead, DECK - POLE.r, START.z + n * POLE.spacing - 1.2)]
      : [vec3(START.x + off, DECK - POLE.r, START.z - POLE.half), vec3(START.x + off, DECK - POLE.r, START.z + POLE.half)]
    world.addCapsule(a, b, POLE.r, { type: 'wood' })
  }
}
/** The same on bearers that stick out past the last pole, as those of the jetty do. One of them is so far to the right of the player, metres. */
export const deckOnBearers = (ahead: number, aside: number) => (world: PhysicsWorld): void => {
  deck(ahead)(world)
  for (const z of [START.z + aside, START.z + aside - 0.9]) world.addCapsule(vec3(START.x + ahead - 2.4, DECK - 0.2, z), vec3(START.x + ahead + 0.1, DECK - 0.2, z), 0.105, { type: 'wood' })
}
/** Level stone that ends so far ahead of the player, with its top at this height. */
export const slab = (ahead: number, top: number) => (world: PhysicsWorld): void =>
  world.addRuins([{ center: vec3(START.x + ahead - 1, top / 2, START.z), half: vec3(1, top / 2, 1.5), rotation: quatFromYaw(0), material: 'stone', part: 'wall' }])

export interface Standing {
  readonly build?: (world: PhysicsWorld) => void
  readonly groundAt?: (ahead: number) => number
  /** The height that the player stands at, metres. Without it they stand on the ground. */
  readonly at?: number
  readonly bank?: Bank
}
/** Somebody who sits down where they stand. They look along +x. */
export const edgeScene = ({ build = () => {}, groundAt = () => 0, at, bank }: Standing) => {
  const scene = walkScene({ build, groundAt })
  const { world, player, look, go } = scene
  if (at !== undefined) player.resume(vec3(START.x, at, START.z), false)
  look.pitch = -0.4
  go(0.5)
  const find = (yaw = look.yaw): Seat | null => findSeat(world, player.feet, yaw, undefined, { bank })
  const sit = (seconds = 2.5, seen?: (moment: Moment) => void): Seat => {
    const seat = find()
    if (!seat) throw new Error('There is no seat')
    player.sitDown(seat, turnBetween(look.yaw, seat.yaw))
    go(seconds, {}, (moment) => {
      look.yaw += clamp(turnBetween(look.yaw, seat.yaw), -TURN * STEP, TURN * STEP)
      seen?.(moment)
    })
    return seat
  }
  const rise = (seconds = 1.6, seen?: (moment: Moment) => void, intent: Partial<MoveIntent> = {}): Moment => { player.standUp(); return go(seconds, intent, seen) }
  return { ...scene, find, sit, rise }
}
export type EdgeScene = ReturnType<typeof edgeScene>
export const ahead = ({ x }: Vec3): number => x - START.x
