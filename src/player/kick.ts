import RAPIER from '@dimforge/rapier3d-compat'
import { add, clamp, distance, lerp, levelLength, scale, smoothstep, vec3, type Vec3 } from '../core/math'
import { FILTER, type Owner, type PhysicsWorld } from '../physics/physicsWorld'
import { BODY, SOLE } from './skeleton'

export const KICK = {
  /** The leg swings forward, the boot lands, and the rest of the body comes to a stop: seconds since the key was pressed. */
  swings: 0.12, lands: 0.3, settles: 0.37,
  /** How far from the middle of the body the boot can land, metres. */
  nearest: 0.35, reach: 0.95,
  /** Height of the swinging boot, and how far below the feet it still reaches. */
  height: 0.2, below: 0.6,
  /** What it does to ice, and its weight as a tool: a boot with a leg behind it. */
  radius: 0.45, force: 1, mass: 1.6,
} as const

/**
 * Where the hip is when the boot lands, seen from the point between the feet, how far from it the ankle can be with the knee still a
 * little bent, and how far the whole body goes along to what is further away: metres.
 */
export const LEG_REACH = { hip: { ahead: 0.068, aside: 0.005, up: 0.925 }, longest: 0.785, along: 0.26 } as const

/**
 * The end of a kick: the leg is as far ahead as it gets, the boot goes back, and stands again, seconds since the key was pressed.
 * A boot that is stopped goes back soon. One that pushes something along goes on for as long as in a film of somebody who does that.
 */
const STOPPED = { highest: 0.37, leaves: 0.37, seconds: 0.68 } as const
const THROUGH = { highest: 0.5, leaves: 0.54, seconds: 0.88 } as const
/** Boots that keep less of their speed than this are stopped, and those that keep more swing all the way through. */
const STOPS = [0.17, 0.33] as const
/** How far a leg swings on, 0..1, whose boot keeps this much of its speed: 0 if it is stopped, 1 if it meets nothing. */
export const throughOf = (goesOn: number): number => smoothstep(...STOPS, goesOn)
export interface KickTimes { readonly highest: number; readonly leaves: number; readonly seconds: number }
export const kickTimes = (goesOn: number): KickTimes => {
  const through = throughOf(goesOn)
  const between = (moment: keyof KickTimes): number => lerp(STOPPED[moment], THROUGH[moment], through)
  return { highest: between('highest'), leaves: between('leaves'), seconds: between('seconds') }
}

const SEARCH_STEP = 0.1
/** Loose things are caught by a boot of this size that passes just above the ground. */
const TOE = { radius: 0.27, ahead: 0.66, height: 0.16 } as const
/** Higher than any loose thing, metres above the feet. */
const ABOVE = 2
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

export type KickTarget =
  | { readonly type: 'ice'; readonly position: Vec3 }
  | { readonly type: 'thing'; readonly owner: Owner; readonly position: Vec3 }

/** Seconds since a kick began, and how much of it is left after something else has ended it early, 0..1. */
export interface KickTime { readonly time: number; readonly share: number }
/** So long it takes until the leg follows something else, seconds. It has to stop first, and to stop there again. */
const GIVING_UP = 0.25
/** A boot that is set against a rock goes there at this share of the speed of a kick, and stays at this moment of it until it is taken off. */
const AGAINST = { pace: 0.9, stays: 0.36 } as const

/** What becomes of a leg: a kick, one that is only drawn back until it is clear what for, or one that pushes with the sole. */
export type Purpose = 'kicks' | 'waits' | 'pushes'
const later = (time: number, purpose: Purpose, dt: number): number => {
  if (purpose === 'waits') return time + dt >= KICK.swings ? time : time + dt
  return purpose === 'pushes' ? Math.min(AGAINST.stays, time + dt * (time < KICK.swings ? 1 : AGAINST.pace)) : time + dt
}

/** The time of a kick. */
export class Kick {
  private state: (KickTime & { readonly before: KickTime; readonly givenUp: boolean; readonly purpose: Purpose }) | null = null

  /** The kick that is going on, between the last two steps. */
  at(alpha = 1): KickTime | null {
    const { state } = this
    return state && { time: lerp(state.before.time, state.time, alpha), share: smoothstep(0, 1, lerp(state.before.share, state.share, alpha)) }
  }

  /** Returns false while the last kick is not over. */
  start(purpose: Purpose = 'kicks'): boolean {
    if (this.state) return false
    const now = { time: 0, share: 1 }
    this.state = { ...now, before: now, givenUp: false, purpose }
    return true
  }
  /** Whether the leg is drawn back and nobody has said yet what for. */
  get isWaiting(): boolean { return this.state?.purpose === 'waits' }
  /** Now it is clear what the leg is for. */
  goOn(purpose: Purpose): void { this.state &&= { ...this.state, purpose } }

  /** The leg is needed for something else. */
  giveUp(): void { this.state &&= { ...this.state, givenUp: true } }

  /** Tells when the leg begins to swing forward, and when the boot lands. The kick is over after so many `seconds`. */
  step(dt: number, seconds: number): 'swings' | 'lands' | null {
    const { state } = this
    if (!state) return null
    const [time, share] = [later(state.time, state.purpose, dt), state.givenUp ? state.share - dt / GIVING_UP : 1]
    this.state = time < seconds && share > 0 ? { time, share, before: { time: state.time, share: state.share }, givenUp: state.givenUp, purpose: state.purpose } : null
    const passes = (moment: number): boolean => !state.givenUp && state.time < moment && time >= moment
    return passes(KICK.swings) ? 'swings' : passes(KICK.lands) ? 'lands' : null
  }
}

/** Distances from the body where the boot could land, the one the player looks at first. */
const distances = (eyeHeight: number, direction: Vec3): readonly number[] => {
  const flat = levelLength(direction)
  const looked = direction.y < 0 ? (eyeHeight * flat) / -direction.y : Infinity
  const wanted = clamp(looked, KICK.nearest, KICK.reach)
  const all = Array.from({ length: Math.floor((KICK.reach - KICK.nearest) / SEARCH_STEP) + 1 }, (_, n) => KICK.nearest + n * SEARCH_STEP)
  return [wanted, ...all.toSorted((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))]
}

/** Whether the boot gets down there, so far ahead of the feet and so much above them. */
const isInReach = (ahead: number, up: number): boolean =>
  Math.hypot(ahead - SOLE - LEG_REACH.hip.ahead, up + BODY.ankle - LEG_REACH.hip.up) < LEG_REACH.longest + LEG_REACH.along

/** The height of solid ice at a spot, or null. */
export type IceAt = (x: number, z: number) => number | null
const isUnderIce = ({ x, y, z }: Vec3, iceAt: IceAt): boolean => (iceAt(x, z) ?? -Infinity) > y

/** The loose thing that the boot meets first. Ice keeps the boot off everything that lies below it. */
const itemAhead = (world: PhysicsWorld, feet: Vec3, ahead: Vec3, iceAt: IceAt): KickTarget | null => {
  const heel = vec3(feet.x, feet.y + TOE.height, feet.z)
  const middle = add(heel, scale(ahead, TOE.ahead))
  let best: { readonly owner: Owner; readonly position: Vec3 } | null = null
  world.rapier.intersectionsWithShape(middle, LEVEL, new RAPIER.Ball(TOE.radius), (collider) => {
    const closest = collider.projectPoint(heel, true)?.point
    // Wood that leans toward the player is hit where the boot gets to it, not next to the knee.
    const position = closest && closest.y > heel.y + TOE.radius ? collider.projectPoint(middle, true)?.point : closest
    const top = position && collider.projectPoint(vec3(position.x, feet.y + ABOVE, position.z), true)?.point
    if (position && top && !isUnderIce(top, iceAt) && (!best || distance(position, heel) < distance(best.position, heel))) best = { owner: world.ownerOf(collider.handle), position }
    return true
  }, undefined, FILTER.items)
  return best && { type: 'thing', ...(best as { readonly owner: Owner; readonly position: Vec3 }) }
}

export interface Stand { readonly feet: Vec3; readonly eye: Vec3; readonly direction: Vec3 }

/** What the boot would hit: something in its way, or else the ice ahead, best of all where the leg gets to. Nobody has to aim exactly. */
export const findKickTarget = (world: PhysicsWorld, { feet, eye, direction }: Stand, iceAt: IceAt): KickTarget | null => {
  const flat = Math.max(1e-6, levelLength(direction))
  const ahead = vec3(direction.x / flat, 0, direction.z / flat)
  const item = itemAhead(world, feet, ahead, iceAt)
  if (item) return item
  const met = world.castRay(vec3(feet.x, feet.y + KICK.height, feet.z), ahead, KICK.reach)
  const hit = met && !isUnderIce(met.point, iceAt) ? met : null
  if (hit && hit.owner.type !== 'ground') return { type: 'thing', owner: hit.owner, position: hit.point }
  const room = hit?.distance ?? Infinity
  let further: Vec3 | null = null
  for (const distance of distances(eye.y - feet.y, direction)) {
    if (distance > room) continue
    const [x, z] = [feet.x + ahead.x * distance, feet.z + ahead.z * distance]
    const y = iceAt(x, z)
    if (y === null || Math.abs(y - feet.y) > KICK.below) continue
    if (isInReach(distance, y - feet.y)) return { type: 'ice', position: vec3(x, y, z) }
    further ??= vec3(x, y, z)
  }
  if (further) return { type: 'ice', position: further }
  return hit && { type: 'thing', owner: hit.owner, position: hit.point }
}
