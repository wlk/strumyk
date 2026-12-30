import { describe, expect, it } from 'vitest'
import { distance, length, quatFromYaw, sub, vec3, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import type { FootPose } from '../src/player/gait'
import { legPose, type LegState } from '../src/player/legPose'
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

/** The sole of the right foot, seen from the ground below its hip. `lifted`: so much room is below it. Metres. */
interface Sole { readonly up: number; readonly ahead?: number; readonly aside?: number; readonly lifted?: number }
const footAt = ({ up, ahead = 0, aside = 0, lifted = up }: Sole): FootPose => ({ at: vec3(BODY.hip.x + aside, up, -ahead), yaw: 0, tilt: 0, slope: 0, lifted })
/** Knee and ankle of the right leg, seen from its hip. The player looks along -z. */
const legOf = (hips: number, sole: Sole, before: LegState | null = null) => {
  const leg = legPose('right', { position: vec3(0, hips, 0), rotation: quatFromYaw(0) }, footAt(sole), 0, null, 0, { leg: before, dt: STEP })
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

  it('of somebody who crouches with one foot up on something does not go into it', () => {
    for (const [hips, up] of [[CROUCHED, 0], [CROUCHED, 0.1], [CROUCHED, 0.18], [RAISED, 0.36]] as const) for (const ahead of [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2]) for (const aside of [-0.05, 0, 0.05]) {
      const above = hips + legOf(hips, { up, ahead, aside, lifted: 0 }).knee.y - up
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
