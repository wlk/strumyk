import { pulled, type Moving } from '../core/math'

/** The knees catch the body like a spring, per second. */
const RATE = 10
/** Hips go between what is below both feet: this far ahead and behind, metres. */
export const HALF_STEP = 0.35
/** So much of the way from what is below the body to the middle between both feet. */
const BETWEEN = 0.5

/** The way of somebody who walks: how high it is half a step ahead and behind, seen from their feet, metres, and how fast they go, m/s. */
export interface Way { readonly ahead: number; readonly behind: number; readonly speed: number }

/** The head is heavy: it goes on as it went, whatever the ground does below the feet, and the knees level that out. */
export interface Knees {
  /** The eyes are so much lower than usual, metres, and get lower so fast, m/s. */
  readonly bend: Moving
  /** How steep the way is, or null in the air. */
  readonly slope: number | null
  /** How fast the way leads up, or the body in the air, m/s. */
  readonly rising: number
}
export const UNBENT: Knees = Object.freeze({ bend: { at: 0, speed: 0 }, slope: 0, rising: 0 })

/** What moves somebody whose feet are in the air. */
export interface Flight {
  /** By so much gravity changes the speed in one step, m/s. */
  readonly falls: number
  /** The head goes where the body goes: in a jump, or when it hits something itself. */
  readonly together: boolean
}

/** Head and feet fall together. Everything else that happens to the feet, such as the edge of something, comes as a surprise. */
const inTheAir = ({ bend, rising: before }: Knees, rise: number, { falls, together }: Flight, dt: number): Knees => {
  const rising = rise / dt
  const surprise = together ? 0 : rising - before - falls
  return { bend: pulled({ at: bend.at, speed: bend.speed + surprise }, 0, RATE, dt), slope: null, rising }
}

/** The head knows a slope, and how fast the player goes. Everything else that the feet do comes as a surprise. */
const onTheGround = ({ bend, slope: before, rising: fell }: Knees, rise: number, { ahead, behind, speed }: Way, dt: number): Knees => {
  const slope = (ahead - behind) / (2 * HALF_STEP)
  const rising = slope * speed
  // Somebody who lands touches the ground somewhere in this step: the head falls on until it ends.
  if (before === null) return { bend: { at: bend.at + rise - (fell - bend.speed) * dt, speed: bend.speed + rising - fell }, slope, rising }
  const between = BETWEEN * ((ahead + behind) / 2)
  return { bend: pulled({ at: bend.at + rise - rising * dt, speed: bend.speed + (slope - before) * speed }, -between, RATE, dt), slope, rising }
}

/** `rise`: how much higher the feet are than one step ago, metres. */
export const levelledOut = (knees: Knees, rise: number, now: Way | Flight, dt: number): Knees =>
  'falls' in now ? inTheAir(knees, rise, now, dt) : onTheGround(knees, rise, now, dt)
