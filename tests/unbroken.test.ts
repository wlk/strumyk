import { describe, expect, it } from 'vitest'
import { distance, length, minimumJerk, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { Unbroken } from '../src/player/unbroken'

const STEP = 1 / 60
const DOWN = vec3(0, -0.9, -0.8)

/** Follows a goal that depends on time. Returns the way, step by step. */
const follow = (goalAt: (time: number) => Vec3, seconds: number): readonly Vec3[] => {
  const movement = new Unbroken()
  return Array.from({ length: Math.round(seconds / STEP) }, (_, n) => {
    movement.fade(STEP)
    return movement.follow(goalAt((n + 1) * STEP), STEP)
  })
}
/** Speed in every step, m/s, and the biggest change of it from one step to the next. */
const speeds = (way: readonly Vec3[]): readonly Vec3[] => way.slice(1).map((now, n) => scale(sub(now, way[n]!), 1 / STEP))
const fastest = (way: readonly Vec3[]): number => Math.max(...speeds(way).map(length))
const jerk = (way: readonly Vec3[]): number => { const all = speeds(way); return Math.max(...all.slice(1).map((now, n) => distance(now, all[n]!))) }

/** Bends down within half a second. */
const bending = (time: number): Vec3 => scale(DOWN, minimumJerk(time / 0.5))

describe('a movement that is never broken', () => {
  it('goes exactly where it should as long as nothing is broken off', () => {
    follow(bending, 1).forEach((now, n) => expect(distance(now, bending((n + 1) * STEP))).toBeLessThan(1e-9))
  })

  it('comes back without a jump from wherever it was broken off, and does not take long', () => {
    for (const end of [0.1, 0.2, 0.25, 0.3, 0.5]) {
      const way = follow((time) => (time < end ? bending(time) : vec3(0, 0, 0)), end + 0.8)
      expect(jerk(way), `broken off after ${end} s`).toBeLessThan(1)
      expect(fastest(way), `broken off after ${end} s`).toBeLessThan(5)
      expect(length(way.at(-1)!), `broken off after ${end} s`).toBeLessThan(0.03)
    }
  })

  it('goes on for a moment with the speed that it had', () => {
    const way = follow((time) => (time < 0.25 ? bending(time) : vec3(0, 0, 0)), 0.5)
    const lowest = Math.min(...way.map(({ y }) => y))
    expect(lowest).toBeLessThan(bending(0.25).y - 0.03)
    expect(lowest).toBeGreaterThan(DOWN.y)
  })

  it('takes up a goal that is somewhere else and moves already', () => {
    const elsewhere = (time: number): Vec3 => vec3(0.5 + time, 0, 0)
    const way = follow((time) => (time < 0.3 ? bending(time) : elsewhere(time)), 1.5)
    expect(jerk(way)).toBeLessThan(1.1)
    expect(distance(way.at(-1)!, elsewhere(1.5))).toBeLessThan(0.01)
  })

  it('stays close to a goal that jumps all the time', () => {
    const restless = (time: number): Vec3 => vec3(Math.round(time / STEP) % 2 ? 0.1 : -0.1, 0, 0)
    for (const now of follow(restless, 10)) expect(length(now)).toBeLessThan(0.3)
  })
})
