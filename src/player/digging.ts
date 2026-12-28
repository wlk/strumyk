import { clamp01, length, lerp, lerp3, minimumJerk, sub, type Vec3 } from '../core/math'
import { bladeAt, FALLS, LANDS, restOf, soilAt, waitFor, type Action, type Blade } from './strokes'

/** One stroke of the shovel. */
export const STROKE_SECONDS = 0.95
/** Soil that slides off the blade needs this long until it lands. */
export const FALLING_SECONDS = STROKE_SECONDS * FALLS
/** A body that bends down has not quite arrived when the stroke begins, seconds. */
const OVERLAP = 0.18
/** The body bends down before the first stroke, and the shovel goes along: seconds, and more of them for every metre that the head moves. Standing up takes longer. */
const BENDING = { least: 0.45, perMetre: 0.3, up: 1.2 } as const
/** The next stroke may be somewhere else: seconds to get the blade there, and more of them for every metre. So many of them pass anyway until it comes back from the side. */
const MOVING = { least: 0.18, perMetre: 0.5, anyway: 0.25 } as const

/** From one stroke to a different one the body rises or goes down in this time, seconds. */
const CHANGING = 0.4

/** Somebody who digs or heaps up soil, stroke after stroke. */
export interface Digging {
  readonly action: Action
  /** Point on the ground, and that of the stroke before. */
  readonly spot: Vec3
  readonly before: Vec3
  /** The blade when the stroke began, and how far the body was bent for the stroke before, metres: null if there was none. */
  readonly from: Blade
  readonly bent: number | null
  /** How far a body is bent that holds the shovel like this, metres. It goes after what the stroke needs, see `followSpot`. */
  readonly depth: number
  /** 0..1: how much soil this stroke has to do with, compared with a full blade. */
  readonly load: number
  /** Seconds since the last order to dig. */
  readonly gone: number
  /** Seconds of it until the stroke begins, until the blade is with the new spot, and until a body that was upright is down. */
  readonly wait: number
  readonly moving: number
  readonly bending: number
  /** How far the body is on its way down, 0..1 with even speed. */
  readonly down: number
}

const timeOf = ({ gone, wait }: Digging): number => gone - wait
export const isStroking = (digging: Digging): boolean => timeOf(digging) < STROKE_SECONDS
/** Until the blade is in the ground, or the soil from it has fallen down. */
export const secondsToLand = (digging: Digging): number => STROKE_SECONDS * LANDS[digging.action] - timeOf(digging)

/** How far the stroke is, up to 1, and below 0 until it begins. */
export const phaseOf = (digging: Digging): number => Math.min(1, timeOf(digging) / STROKE_SECONDS)
/** 0..1: how much body and shovel are with it. */
export const downOf = ({ down }: Digging): number => minimumJerk(down)
export const spotAt = ({ before, spot, gone, moving }: Digging): Vec3 => lerp3(before, spot, minimumJerk(gone / moving))
/** How far the body bends for a stroke at this moment, metres. `wanted`: what the stroke asks for. The one before may have asked for more or less. */
export const bentOf = ({ bent, gone }: Digging, wanted: number): number => (bent === null ? wanted : lerp(bent, wanted, minimumJerk(gone / CHANGING)))
export const bladeOf = (digging: Digging, phase = phaseOf(digging)): Blade => bladeAt(digging.action, digging.from, -digging.wait / STROKE_SECONDS, phase)
/** 0..1: how full the blade is at the moment. */
export const soilOn = (digging: Digging): number => digging.load * soilAt(digging.action, phaseOf(digging))

/**
 * A stroke that follows on another one, or not. `before`: where the blade works at the moment. `far`: how far the head of an upright
 * player has to go down for this, metres, and `depth` how far that is for a first stroke.
 */
export const beginStroke = (now: Digging | null, action: Action, spot: Vec3, before: Vec3, far: number, depth = 0): Digging => {
  const down = now?.down ?? 0
  const bending = BENDING.least + BENDING.perMetre * far
  const moving = MOVING.least + MOVING.perMetre * length(sub(spot, before))
  const from = now ? bladeOf(now) : restOf(action)
  const wait = Math.max((1 - down) * bending - OVERLAP, moving - MOVING.anyway, waitFor(action, from, STROKE_SECONDS))
  return { action, spot, before, from, bent: now?.depth ?? null, depth: now?.depth ?? depth, load: 1, gone: 0, wait, moving, bending, down }
}

/** Some time later. Null when nothing is left to be seen of it. */
export const digOn = (before: Digging, dt: number): Digging | null => {
  const change = isStroking(before) ? dt / before.bending : -dt / (before.bending * BENDING.up)
  const now = { ...before, gone: before.gone + dt, down: clamp01(before.down + change) }
  return now.down > 0 ? now : null
}
