import { beforeAll, describe, expect, it } from 'vitest'
import { dot, length, scale, sub } from '../src/core/math'
import type { Simulation } from '../src/game/simulation'
import { STEP } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import type { MoveIntent } from '../src/player/player'
import { SIDES, type Side } from '../src/player/skeleton'
import { growForest, kicked, landing, LAST_STEP, otherThan, PACES, slidingOf, YAW, type Moment } from './kickScene'
import { solePoints } from './walkScene'
import { place } from './weight'

let sim: Simulation
beforeAll(async () => { sim = await growForest() }, 60_000)

/** Until then the leg that kicks is behind the other one, seconds. */
const BEHIND = 0.15
/** So far at least, metres: the end of a slow step brings the feet as close together as 10 cm. */
const APART = 0.05
/** No foot changes its speed by more than this from one step to the next, m/s. That of a runner who lands does it by 4.6. */
const SUDDEN = 5
/** At different moments of a step, seconds after they set off. */
const BEFORE = Array.from({ length: 8 }, (_, i) => 0.8 + i * 0.07)
/** Kicks at all these moments. Several tests look at the same ones. */
const known = new Map<Partial<MoveIntent>, readonly (readonly Moment[])[]>()
const kicksOf = (walk: Partial<MoveIntent>): readonly { readonly before: string; readonly moments: readonly Moment[] }[] => {
  const all = known.get(walk) ?? BEFORE.map((before) => kicked({ walk, before }))
  known.set(walk, all)
  return all.map((moments, i) => ({ before: BEFORE[i]!.toFixed(2), moments }))
}

describe('kicks on the way', () => {
  it.each(PACES)('whoever walks %s goes slowly and stands on one foot, ahead of the other, until the leg is back', (_, walk) => {
    const sides = kicksOf(walk).map(({ before, moments }) => {
      const { side } = moments[0]!.swing!
      const other = otherThan(side)
      const swinging = moments.filter(({ swing }) => swing && swing.time > LAST_STEP)
      const { pose } = moments.find(({ time }) => time >= BEHIND)!
      const ahead = (each: Side): number => dot(place(pose, `${each}:foot`), aheadOf(YAW))
      expect(ahead(side), `after ${before} s`).toBeLessThan(ahead(other) - APART)
      for (const { time, speed } of slidingOf(swinging, other)) expect(speed, `after ${before} s, ${time.toFixed(2)} s into the kick`).toBeLessThan(0.1)
      // Runners need a moment to slow down.
      expect(landing(moments).pace).toBeLessThan(1)
      expect(moments.at(-1)!.pace).toBeGreaterThan(landing(moments).pace + 0.1)
      return side
    })
    expect(new Set(sides).size).toBe(2)
  })

  it.each(PACES)('somebody who walks %s and has to make one more step pushes off from the ground for it', (_, walk) => {
    const pushed = kicksOf(walk).map(({ before, moments }) => {
      const [{ pose, feet, swing }] = moments as [Moment]
      const { side, onto } = swing!
      const lowest = Math.min(...solePoints({ pose }, side).map(({ x, y, z }) => y - sim.ground.heightAt(x, z)))
      // A foot that is far behind has done that already.
      if (!onto || lowest > 0.02 || dot(sub(feet, place(pose, `${side}:foot`)), aheadOf(YAW)) > 0.25) return false
      for (const { time, speed } of slidingOf(moments.slice(0, 3), side)) expect(speed, `after ${before} s, ${time.toFixed(2)} s into the kick`).toBeLessThan(0.3)
      return true
    })
    expect(pushed).toContain(true)
  })

  it.each(PACES)('the feet of somebody who walks %s and kicks go from one movement into the next', (_, walk) => {
    for (const { before, moments } of kicksOf(walk)) {
      for (const side of SIDES) {
        const speeds = moments.slice(1).map((now, i) => ({
          time: now.time, speed: scale(sub(sub(place(now.pose, `${side}:foot`), now.feet), sub(place(moments[i]!.pose, `${side}:foot`), moments[i]!.feet)), 1 / STEP),
        }))
        speeds.slice(1).forEach(({ time, speed }, i) => {
          expect(length(sub(speed, speeds[i]!.speed)), `${side} foot after ${before} s, ${time.toFixed(2)} s into the kick`).toBeLessThan(SUDDEN)
        })
      }
    }
  })
})
