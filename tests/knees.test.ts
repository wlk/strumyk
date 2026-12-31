import { describe, expect, it } from 'vitest'
import { distance, dot, length, quatFromAxis, rotate, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import type { FootPose } from '../src/player/gait'
import { legPose, rollToReach, tilted, type LegState } from '../src/player/legPose'
import { BODY, SHIN, THIGH } from '../src/player/skeleton'

/** Hips of somebody who stands with the knees a little bent, of somebody who crouches, and who crouches with one foot up on something high. Metres. */
const UPRIGHT = 0.9
const CROUCHED = 0.5
const RAISED = 0.62
/** No calf gets closer to the thigh than with this much between hip and ankle, metres. */
const FOLDED = 0.22
/** How fast a foot swings forward, and more than the knee of such a leg needs for that, m/s. */
const SWING = 4
const QUICK = 16

/** The feet of somebody who crouches point outward, radians. */
const OUTWARD = 0.45
/** The sole of the right foot, seen from the ground below its hip. `lifted`: so much room is below it. Metres. */
interface Sole { readonly up: number; readonly ahead?: number; readonly aside?: number; readonly lifted?: number; readonly outward?: number }
const footAt = ({ up, ahead = 0, aside = 0, lifted = up, outward = 0 }: Sole): FootPose => ({ at: vec3(BODY.hip.x + aside, up, -ahead), yaw: -outward, tilt: 0, slope: 0, lifted })
/** A back that leans ahead by this, radians. */
const leaning = (ahead: number) => quatFromAxis(vec3(1, 0, 0), -ahead)
/**
 * Knee and ankle of the right leg, seen from its hip. The player looks along -z, with a back that leans by `bent`, radians. The foot rolls onto
 * its toes if the ankle needs that.
 */
const legOf = (hips: number, sole: Sole, before: LegState | null = null, bent = 0) => {
  const [pelvis, flat] = [{ position: vec3(0, hips, 0), rotation: leaning(bent) }, footAt(sole)]
  const foot = tilted(flat, flat.tilt + rollToReach('right', pelvis, flat, 0, before))
  const leg = legPose('right', pelvis, foot, 0, null, 0, { leg: before, dt: STEP })
  const at = (bone: 'thigh' | 'shin' | 'foot'): Vec3 => leg.bones.find(([name]) => name === `right:${bone}`)![1].position
  return { knee: sub(at('shin'), at('thigh')), ankle: sub(at('foot'), at('thigh')), leg }
}

describe('the knee', () => {
  it('is ahead of a leg that stands', () => {
    for (const ahead of [-0.3, 0, 0.3]) {
      const { knee, ankle } = legOf(UPRIGHT, { up: 0, ahead, lifted: 0 })
      expect(-knee.z, `foot ${ahead} m ahead`).toBeGreaterThan(-ankle.z / 2)
    }
  })

  it('is below the foot of a runner that comes up behind, and above one that is lifted onto something', () => {
    const [behind, ahead] = [legOf(UPRIGHT, { up: 0.75, ahead: -0.35 }), legOf(UPRIGHT, { up: 0.75, ahead: 0.4 })]
    expect(behind.knee.y).toBeLessThan(behind.ankle.y - 0.1)
    expect(ahead.knee.y).toBeGreaterThan(ahead.ankle.y + 0.1)
  })

  it('takes a moment to get to the other side when the foot passes right below the hip', () => {
    for (const up of [0.6, 0.65, 0.7]) for (const aside of [-0.02, 0.02]) {
      let before = legOf(UPRIGHT, { up, aside, ahead: -0.4 })
      for (let ahead = -0.4; ahead < 0.4; ahead += SWING * STEP) {
        const now = legOf(UPRIGHT, { up, aside, ahead }, before.leg)
        expect(distance(now.knee, before.knee) / STEP, `${up} m up, ${ahead.toFixed(2)} m ahead`).toBeLessThan(QUICK)
        before = now
      }
    }
  })

  it('makes room for a chest that bends down to it', () => {
    /** From the middle of the back to the middle of a thigh beside the chest, metres: clothes give way. */
    const BESIDE = 0.145
    for (const bent of [0.7, 0.9, 1.1]) for (const up of [0, 0.15, 0.3, 0.45]) for (const ahead of [-0.1, 0, 0.1, 0.2, 0.3]) for (const outward of [OUTWARD, 0, -0.2]) {
      const { knee } = legOf(CROUCHED, { up, ahead, outward }, null, bent)
      const [back, at] = [rotate(leaning(bent), vec3(0, 1, 0)), vec3(knee.x + BODY.hip.x, knee.y, knee.z)]
      expect(length(sub(at, scale(back, dot(at, back)))), `bent by ${bent}, foot ${up} m up, ${ahead} m ahead, turned out by ${outward}`).toBeGreaterThan(BESIDE)
    }
  })

  it('points where the foot does, inward as well as outward', () => {
    // Hips of somebody who bends the knees a little: a leg that is nearly straight has no direction.
    for (const outward of [-0.5, -0.3, 0, 0.3, 0.5]) {
      const { knee, ankle } = legOf(0.8, { up: 0, lifted: 0, outward })
      const off = sub(knee, scale(ankle, 0.5))
      expect(Math.abs(Math.atan2(off.x, -off.z) - outward), `foot turned out by ${outward}`).toBeLessThan(0.15)
    }
  })

  it('of somebody who crouches with one foot up on something does not go into it', () => {
    for (const [hips, up] of [[CROUCHED, 0], [CROUCHED, 0.1], [CROUCHED, 0.18], [RAISED, 0.36]] as const) for (const ahead of [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2]) for (const aside of [-0.05, 0, 0.05]) {
      const above = hips + legOf(hips, { up, ahead, aside, lifted: 0, outward: OUTWARD }).knee.y - up
      expect(above, `foot ${up} m up, ${ahead} m ahead, ${aside} m to the side`).toBeGreaterThan(-0.01)
    }
  })
})

describe('a leg', () => {
  it('folds no further than until the calf meets the thigh: the foot passes below the hip', () => {
    for (let up = 0.3; up < 1.1; up += 0.05) for (let ahead = -0.3; ahead <= 0.3; ahead += 0.05) {
      const { ankle } = legOf(UPRIGHT, { up, ahead })
      expect(length(ankle), `foot ${up.toFixed(2)} m up, ${ahead.toFixed(2)} m ahead`).toBeGreaterThan(FOLDED - 0.001)
      expect(length(ankle)).toBeLessThan(THIGH + SHIN)
    }
  })

  it('has no place beside the hip where the foot has to go around it all at once', () => {
    for (const up of [0.6, 0.7, 0.8, 0.9]) for (const aside of [-0.18, -0.12, -0.06, 0, 0.06]) {
      let before: Vec3 | null = null
      for (let ahead = -0.4; ahead < 0.4; ahead += 0.002) {
        const { ankle } = legOf(UPRIGHT, { up, aside, ahead })
        if (before) expect(distance(ankle, before), `${up} m up, ${aside} m to the side, ${ahead.toFixed(3)} m ahead`).toBeLessThan(0.02)
        before = ankle
      }
    }
  })

  it('does not jump when its foot is lifted right past the hip', () => {
    for (const ahead of [-0.1, 0, 0.1, 0.15]) for (const aside of [-0.05, 0, 0.05]) {
      let before = legOf(UPRIGHT, { up: 0.4, ahead, aside })
      for (let up = 0.4; up < 1.4; up += SWING * STEP) {
        const now = legOf(UPRIGHT, { up, ahead, aside }, before.leg)
        expect(distance(now.ankle, before.ankle) / STEP, `${up.toFixed(2)} m up, ${ahead} m ahead, ${aside} m to the side`).toBeLessThan(QUICK)
        before = now
      }
    }
  })
})

describe('a foot on the ground', () => {
  it('rolls onto its heel where a flat sole is too far ahead for the leg, and onto its toes where it is left behind', () => {
    const rolled = (ahead: number): number => rollToReach('right', { position: vec3(0, UPRIGHT, 0), rotation: leaning(0) }, footAt({ up: 0, ahead, lifted: 0 }), 0, null)
    expect(rolled(0.1)).toBe(0)
    for (const far of [0.4, 0.5, 0.6]) {
      expect(rolled(far), `${far} m ahead`).toBeLessThan(-0.1)
      expect(rolled(-far), `${far} m behind`).toBeGreaterThan(0.1)
    }
  })
})
