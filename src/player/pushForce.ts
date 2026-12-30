import { add, clamp, clamp01, cross, dot, ease, length, lerp, rotate, scale, smoothstep, sub, vec3, type Vec3 } from '../core/math'
import type { Item } from '../physics/physicsWorld'

/**
 * What somebody can push or pull with who puts the whole body into it, newtons: enough for 48 kg, more than any loose rock weighs that
 * lies in the forest by itself. A part of it lifts, so that the rock does not dig itself into the ground.
 */
export const STRENGTH = { most: 400, lift: 0.1 } as const
/** The ground holds a rock with this much force for each of its kilograms, newtons. One that the hands cannot break loose does not creep either. */
const GROUND = 8.3
/** Speed that hands or a boot want to give to a light rock and to a heavy one, m/s, and what these weigh, kilograms. The ground takes some of it. */
const SPEED = { light: 0.88, heavy: 0.48, from: 4, to: 38 } as const
/** The rock is that fast within a few steps if the strength is enough, 1/s. */
const RESPONSE = 25
/**
 * The hands hold the rock: it does not roll away from them, and turns with whoever pushes it. Per second, and at most, radians per second.
 * It lies as the ground wants it, but where it leans further than `leans`, sine of the angle, the wrists bring it back.
 */
const HELD = { rate: 30, turning: 8, fastest: 1.4, leans: 0.1, righting: 8 } as const
/** Slower than this a rock lies still, m/s. */
const STILL = 0.005
/** Speed that a rock keeps when the hands let go of it: they stop it, 0..1. */
const KEPT = 0.3

/** Whether somebody can break something of this weight loose, kilograms. */
export const canMove = (mass: number): boolean => mass * GROUND <= STRENGTH.most

export interface PushOn {
  /** Level direction in which the rock is to go. */
  readonly way: Vec3
  /** Level direction from the body to the rock, now and as it was seen from the rock when hands or boot were set on it. */
  readonly ahead: Vec3
  readonly into: Vec3
  /** Upward, as it was seen from there. */
  readonly up: Vec3
  /** Newtons, at most. */
  readonly strength: number
  /** 0..1: arms or a leg that are nearly stretched cannot push as fast. */
  readonly reach: number
  /** Half the height of the rock, metres. */
  readonly half: number
}

/** Pushes or pulls a loose rock for one step. Returns the force that it took, newtons. */
export const pushOn = ({ body, mass }: Item, { way, ahead, into, up, strength, reach, half }: PushOn, dt: number): number => {
  const moving = body.linvel()
  const missing = sub(scale(way, lerp(SPEED.light, SPEED.heavy, smoothstep(SPEED.from, SPEED.to, mass)) * reach), vec3(moving.x, 0, moving.z))
  // Nobody holds it back: what is faster than the hands are they let go. The ground takes its share all the time.
  const share = clamp01(dot(missing, way) * RESPONSE)
  const wanted = scale(add(scale(missing, RESPONSE), scale(way, GROUND)), mass * share)
  const force = scale(wanted, Math.min(1, strength / Math.max(1e-6, length(wanted))))
  const used = length(force)
  // Down where the ground holds it: pushed at its middle it rolled over at every bump.
  body.applyImpulseAtPoint(scale(add(force, vec3(0, used * STRENGTH.lift, 0)), dt), add(body.worldCom(), vec3(0, -half, 0)), true)
  keepFromRolling(body, { ahead, into, up }, dt)
  return used
}

/** Wrists keep the rock from rolling, and turn it along. */
export const keepFromRolling = (body: Item['body'], { ahead, into, up }: Pick<PushOn, 'ahead' | 'into' | 'up'>, dt: number): void => {
  const [now, top] = [rotate(body.rotation(), into), rotate(body.rotation(), up)]
  const off = Math.atan2(cross(now, ahead).y, dot(now, ahead))
  const lean = cross(top, vec3(0, 1, 0))
  const back = scale(lean, HELD.righting * Math.max(0, 1 - HELD.leans / Math.max(1e-6, length(lean))))
  const turn = add(back, vec3(0, clamp(off * HELD.turning, -HELD.fastest, HELD.fastest), 0))
  const spin = body.angvel()
  body.setAngvel(add(spin, scale(sub(turn, spin), ease(HELD.rate, dt))), true)
}

/** Hands that only hold a rock do not let it move on, for one step. Nothing rolls between two hands, so the ground holds it, too, also on a slope. */
export const holdStill = ({ body, mass }: Item, strength: number, dt: number): void => {
  const { x, y, z } = body.linvel()
  const speed = Math.hypot(x, z)
  if (body.isSleeping() || speed < STILL) return
  const left = Math.max(0, 1 - (strength * dt) / (speed * mass))
  body.setLinvel(vec3(x * left, y, z * left), true)
  body.setAngvel(vec3(0, 0, 0), true)
}

export const letGoOf = ({ body }: Item): void => {
  body.setLinvel(scale(body.linvel(), KEPT), true)
  body.setAngvel(vec3(0, 0, 0), true)
}
