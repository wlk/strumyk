import { beforeAll, describe, expect, it } from 'vitest'
import { length, quatFromYaw, rotate, scale, sub, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { SIDES } from '../src/player/skeleton'
import { walkAtRandom } from './randomWalker'
import type { Moment } from './walkScene'

beforeAll(loadRapier)

/**
 * A little more than what 96 of these walkers reached in 32 minutes, m/s: eyes and hips of somebody who falls and ducks at the same
 * time, a foot in the air, and a knee, seen from its hip: only one of them was quicker, above a foot that was left behind on something
 * high. `hand`: how much a hand changes its speed from one step to the next, seen from the chest.
 */
const MOST = { eyes: 12.5, hips: 11.5, foot: 20, knee: 21, hand: 7.5 } as const
const WALKERS = [1, 2, 3, 4, 5, 6, 7, 8] as const
const SECONDS = 20
/** Places after a step. Hands are seen from the chest: they move with the body. */
const placesOf = ({ pose, eye }: Moment, yaw: number) => {
  const at = (bone: Parameters<typeof pose.get>[0]): Vec3 => pose.get(bone)!.position
  const seen = (point: Vec3): Vec3 => rotate(quatFromYaw(-yaw), sub(point, at('chest')))
  return {
    eyes: eye, hips: at('pelvis'), feet: SIDES.map((side) => at(`${side}:foot`)), knees: SIDES.map((side) => sub(at(`${side}:shin`), at(`${side}:thigh`))),
    hands: SIDES.map((side) => seen(at(`${side}:hand`))),
  }
}

describe('whichever way somebody goes among trunks, jumps, crouches and climbs', () => {
  it.each(WALKERS)('no part of the body jumps (walker %i)', (seed) => {
    let before: ReturnType<typeof placesOf> | null = null
    let speeds: readonly Vec3[] | null = null
    walkAtRandom(seed, SECONDS, (moment, time, { look }) => {
      const when = `after ${time.toFixed(2)} s${moment.share === null ? '' : `, climbing ${moment.share.toFixed(2)}`}`
      const [now, last] = [placesOf(moment, look.yaw), before]
      if (last) {
        expect(length(sub(now.eyes, last.eyes)) / STEP, `eyes ${when}`).toBeLessThan(MOST.eyes)
        expect(length(sub(now.hips, last.hips)) / STEP, `hips ${when}`).toBeLessThan(MOST.hips)
        now.feet.forEach((foot, i) => expect(length(sub(foot, last.feet[i]!)) / STEP, `foot ${when}`).toBeLessThan(MOST.foot))
        now.knees.forEach((knee, i) => expect(length(sub(knee, last.knees[i]!)) / STEP, `knee ${when}`).toBeLessThan(MOST.knee))
        const faster = now.hands.map((hand, i) => scale(sub(hand, last.hands[i]!), 1 / STEP))
        speeds?.forEach((speed, i) => expect(length(sub(faster[i]!, speed)), `hand ${when}`).toBeLessThan(MOST.hand))
        speeds = faster
      }
      before = now
    })
  })
})
