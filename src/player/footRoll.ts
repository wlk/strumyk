import { clamp, lerp, smoothstep } from '../core/math'
import { BODY, TOES } from './skeleton'

/** The round edge of the heel, seen from the ankle, and the tip of the boot, seen from the joint of the toes. Metres. */
export const HEEL_EDGE = { behind: 0.032, below: BODY.ankle - 0.045, radius: 0.045 } as const
const TIP = { ahead: 0.07, up: 0.01 } as const
/** The toes stay on the ground until the foot is this steep, radians. */
const TOE_BEND = 0.7

/** Pitch of the foot, radians: toes down (+) or up (-). */
const WALK = {
  /** The heel comes down first, the sole lies flat after this part of the time on the ground, and the heel leaves again here. */
  contact: -0.35, flat: 0.14, heelOff: 0.5, toeOff: 0.95,
  /** In the air the foot is level again after this part of its way. */
  level: 0.85,
} as const
/**
 * Runners land on nearly the whole foot, and the sole of the lifted boot shows backwards: steepest in the middle of the first
 * `folds` of its way. After this part of the way the foot turns `forward` for the landing.
 */
const RUN = { contact: -0.12, lifted: 1.25, folds: 0.4, forward: 0.3, level: 0.9 } as const
/** Somebody who walks backwards comes down with the toes, and rolls less. */
const BACKWARDS = 0.65

export interface Ankle { readonly ahead: number; readonly up: number }

/** Where the ankle is when the foot rolls over its heel or its toes without sliding: seen from the ankle of the flat foot, but `up` from the ground. */
export const ankleAt = (tilt: number): Ankle => {
  if (tilt <= 0) {
    const [sin, cos] = [Math.sin(-tilt), Math.cos(tilt)]
    return { ahead: -HEEL_EDGE.behind + HEEL_EDGE.radius * tilt + HEEL_EDGE.behind * cos - HEEL_EDGE.below * sin, up: HEEL_EDGE.radius + HEEL_EDGE.below * cos + HEEL_EDGE.behind * sin }
  }
  const { ahead, up } = toesAt(tilt)
  const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)]
  const height = BODY.ankle - TOES.up
  return { ahead: ahead - TOES.ahead * cos + height * sin, up: up + height * cos + TOES.ahead * sin }
}

/** Pitch of the toes: they follow the foot only when it is very steep. */
export const toePitch = (tilt: number): number => (tilt > 0 ? Math.max(0, tilt - TOE_BEND) : tilt)

/** The joint of the toes, seen from the ankle of the flat foot. */
const toesAt = (tilt: number): Ankle => {
  const pitch = toePitch(tilt)
  const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)]
  const height = TOES.up - TIP.up
  return { ahead: TOES.ahead + TIP.ahead - TIP.ahead * cos + height * sin, up: TIP.up + height * cos + TIP.ahead * sin }
}

/** Pitch of a foot on the ground, `t` of the time between landing and leaving, of somebody who walks forward. */
const onGround = (t: number, running: number): number => {
  const landing = lerp(WALK.contact, RUN.contact, running) * (1 - smoothstep(0, WALK.flat, t))
  const push = clamp((t - WALK.heelOff) / (1 - WALK.heelOff), 0, 1)
  return landing + WALK.toeOff * push * push
}
/** Pitch of a foot in the air, `t` of the way from leaving to landing. */
const inTheAir = (t: number, running: number): number => {
  const walking = lerp(WALK.toeOff, WALK.contact, smoothstep(0, WALK.level, t))
  const folded = lerp(WALK.toeOff, RUN.lifted, Math.sin(Math.min(1, t / RUN.folds) * Math.PI) ** 2)
  return lerp(walking, lerp(folded, RUN.contact, smoothstep(RUN.forward, RUN.level, t)), running)
}

/** `forward` 1 walks ahead, -1 backwards, 0 to the side: with flat feet. `effort` 0..1 makes small steps flat as well. */
export interface Rolling { readonly running: number; readonly forward: number; readonly effort: number }
export const tiltOnGround = (t: number, { running, forward, effort }: Rolling): number =>
  (forward >= 0 ? onGround(t, running) * forward : onGround(1 - t, 0) * -forward * BACKWARDS) * effort
export const tiltInTheAir = (t: number, { running, forward, effort }: Rolling): number =>
  (forward >= 0 ? inTheAir(t, running) * forward : inTheAir(1 - t, 0) * -forward * BACKWARDS) * effort
