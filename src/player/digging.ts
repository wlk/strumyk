import { clamp01, length, lerp3, minimumJerk, sub, type Vec3 } from '../core/math'

/** One stroke of the shovel, and the part of it after which the blade is as deep in the ground as it gets, or turned over above it. */
export const STROKE_SECONDS = 0.5
export const BITES = 0.5
/** The blade already goes down in the last moments of whatever comes before the stroke, seconds. */
const OVERLAP = 0.18
/** The body bends down before the first stroke: seconds, and more of them for every metre that the head moves. Standing up takes longer. */
const BENDING = { least: 0.25, perMetre: 0.55, up: 1.2 } as const
/** The next stroke may be somewhere else: seconds to get the blade there, and more of them for every metre. */
const MOVING = { least: OVERLAP, perMetre: 0.5 } as const

/** Somebody who digs or heaps up soil, stroke after stroke. */
export interface Digging {
  readonly action: 'dig' | 'heap'
  /** Point on the ground, and that of the stroke before. */
  readonly spot: Vec3
  readonly before: Vec3
  /** Seconds since the last order to dig. */
  readonly gone: number
  /** Seconds of it until the stroke begins, until the blade is above the spot, and until a body that was upright is down. */
  readonly wait: number
  readonly moving: number
  readonly bending: number
  /** How far the body is on its way down, 0..1 with even speed. */
  readonly down: number
}

const timeOf = ({ gone, wait }: Digging): number => gone - wait
export const isStroking = (digging: Digging): boolean => timeOf(digging) < STROKE_SECONDS
/** Until the blade bites. */
export const secondsToBite = (digging: Digging): number => STROKE_SECONDS * BITES - timeOf(digging)

/** 0..1: how far the stroke is, and how much body and shovel are with it. */
export const phaseOf = (digging: Digging): number => clamp01(timeOf(digging) / STROKE_SECONDS)
export const downOf = ({ down }: Digging): number => minimumJerk(down)
export const spotAt = ({ before, spot, gone, moving }: Digging): Vec3 => lerp3(before, spot, minimumJerk(gone / moving))

/** A stroke that follows on another one, or not. `before`: where the blade is at the moment. `far`: how far the head of an upright player has to go down for this, metres. */
export const beginStroke = (now: Digging | null, action: Digging['action'], spot: Vec3, before: Vec3, far: number): Digging => {
  const down = now?.down ?? 0
  const bending = BENDING.least + BENDING.perMetre * far
  const moving = MOVING.least + MOVING.perMetre * length(sub(spot, before))
  return { action, spot, before, gone: 0, wait: Math.max(0, Math.max((1 - down) * bending, moving) - OVERLAP), moving, bending, down }
}

/** Some time later. Null when nothing is left to be seen of it. */
export const digOn = (before: Digging, dt: number): Digging | null => {
  const change = isStroking(before) ? dt / before.bending : -dt / (before.bending * BENDING.up)
  const now = { ...before, gone: before.gone + dt, down: clamp01(before.down + change) }
  return now.down > 0 ? now : null
}
