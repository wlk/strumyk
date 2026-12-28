import { add, clamp01, lerp, pulled, scale, smoothstep, vec3, type Moving, type Vec3 } from '../core/math'
import { rightOf } from './head'

/**
 * The step that is being made: how many were made before, how much of it is done, and its length in metres. `backwards`: whoever
 * goes straight to the side makes it backward. The step counter decides that once, for everybody who draws the walker.
 */
export interface Stride { readonly count: number; readonly progress: number; readonly length: number; readonly backwards?: boolean }

/** Between these speeds a walk turns into a run, m/s. */
const RUN = { from: 2.3, to: 3.2 } as const
/** 0 walking, 1 running. */
export const runningAt = (speed: number): number => smoothstep(RUN.from, RUN.to, speed)

/** `ratio` makes steps of 0.78 m at 2.1 m/s; `rate` counts the steps of a runner per second. */
const STEPS = { ratio: 0.538, rate: 3.3, least: 0.3 } as const
/** Who does not see the way makes steps that are shorter by this part, and more of them. */
const BACKWARDS = 0.15
/**
 * Length of a step, metres. Whoever walks faster makes longer and quicker steps, and keeps the ratio between the two:
 * the length grows with the root of the speed. Whoever runs keeps the rate. So slow people, with a load or in deep
 * water, make short steps instead of long ones in slow motion. `forward`: 1 ahead, 0 to the side, -1 backwards.
 */
export const stepLength = (speed: number, forward = 1): number =>
  Math.max(STEPS.least, Math.max(STEPS.ratio * Math.sqrt(speed), speed / STEPS.rate) * (1 - BACKWARDS * Math.max(0, -forward)))

/** Neither the body nor the view begins or stops to swing at once, even if a trunk stops the player or a jump ends. Between walking and running lies about one step. Per second. */
export const SWINGING = 14
/** Slower than this the body only begins to swing, m/s. */
const FULL_SWING = 0.9
/** The middle of the time on both feet, counted in steps from the landing of a foot. For a runner that is the middle of the flight before it. */
const CENTRE = { walking: 0.07, running: -0.15 } as const
/** Half of the way up and down: walking it grows with the square of the step, like that of a pendulum turned upside down. Metres. */
const RISE = { walking: 0.0247, running: 0.022 } as const
const ASIDE = { walking: 0.012, running: 0.006 } as const
/** How far the hips go up and down for every metre of the head. */
const HIPS = 2

/** What the steps do to the body. */
export interface Sway {
  /** Height compared with the mean, and shift to the right, metres. */
  readonly up: number
  readonly aside: number
  /** How much deeper than the head the hips go down between two steps, metres: the back keeps the eyes steady. */
  readonly dip: number
  /** Which leg is ahead of the body, and which one carries it: 1 is the right one, -1 the left one. */
  readonly ahead: number
  readonly weight: number
  readonly running: number
  /** 0 standing, 1 walking with full steps. */
  readonly size: number
}

/** What the body still feels of its speed, m/s, how much it swings with the steps, and how much of a run it is, both 0..1. */
export interface Swinging { readonly speed: Moving; readonly size: Moving; readonly run: Moving }
const steady = (at: number): Moving => ({ at, speed: 0 })
export const sizeAt = (speed: number): number => clamp01(speed / FULL_SWING)
/** Of somebody who has had this speed for a while. */
export const swingingAt = (speed: number): Swinging => ({ speed: steady(speed), size: steady(sizeAt(speed)), run: steady(runningAt(speed)) })
export const swungOn = (before: Swinging, speed: number, grounded: boolean, dt: number): Swinging => {
  const to = (what: keyof Swinging, goal: number): Moving => pulled(before[what], goal, SWINGING, dt)
  return { speed: to('speed', grounded ? speed : 0), size: to('size', grounded ? sizeAt(speed) : 0), run: grounded ? to('run', runningAt(speed)) : before.run }
}
export const swingingBetween = (before: Swinging, after: Swinging, alpha: number): Swinging => {
  const part = (what: keyof Swinging): Moving => steady(lerp(before[what].at, after[what].at, alpha))
  return { speed: part('speed'), size: part('size'), run: part('run') }
}

/**
 * A walker is lowest with both feet on the ground and highest above the one that carries them. A runner falls onto the
 * bent leg, and is highest in the air.
 */
export const swayOf = ({ count, progress }: Stride, { speed: { at: speed }, size: { at: size }, run: { at: running } }: Swinging): Sway => {
  // Two steps are one round: the right foot lands at even numbers, the left one at odd ones.
  const phase = Math.PI * ((count % 2) + progress - lerp(CENTRE.walking, CENTRE.running, running))
  const [weight, ahead] = [Math.sin(phase) * size, Math.cos(phase) * size]
  // Not the length of this step: the next one may be much shorter, and the body would fall when it begins.
  const walked = RISE.walking * stepLength(speed) ** 2 * (1 - running) * size
  return {
    up: Math.cos(2 * phase) * (RISE.running * running * size - walked), dip: (Math.cos(2 * phase) + 1) * walked * (HIPS - 1),
    aside: weight * lerp(ASIDE.walking, ASIDE.running, running), ahead, weight, running, size,
  }
}

/** Where the eyes are that the steps carry up and down, and from side to side. */
export const swayed = (eyes: Vec3, yaw: number, { up, aside }: Sway): Vec3 => add(eyes, add(scale(rightOf(yaw), aside), vec3(0, up, 0)))
