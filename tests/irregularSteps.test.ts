import { describe, expect, it } from 'vitest'
import { add, distance, length, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import type { Footing } from '../src/player/foothold'
import { Gait, type Lunge } from '../src/player/gait'
import { SIDES, type Side } from '../src/player/skeleton'
import { stepLength } from '../src/player/sway'

const STILL = vec3(0, 0, 0)
/** Metres per second: sneaking, walking and running. */
const PACES = [1.05, 2.1, 4.3] as const
/** A foot in the air is about three times as fast as the walker, with a little more for sudden turns, and for the first step of a bent body: m/s. */
const fastestFor = (speed: number, lunge: Lunge | null = null): number => speed * 3.6 + (lunge ? 2 : 1.5)

interface Moment { readonly motion: Vec3; readonly lunge?: Lunge | null }
/**
 * Somebody whose way changes at any time. `count` is the number of steps they have made before, and the part of the next one.
 * Returns how fast each foot was at most, m/s.
 */
const fastestFeet = (seconds: number, at: (t: number) => Moment, count = 1.5): Readonly<Record<Side, number>> => {
  const gait = new Gait()
  let [feet, steps] = [STILL, count]
  let before: Readonly<Record<Side, Vec3>> | null = null
  const fastest = { left: 0, right: 0 }
  for (let t = 0; t < seconds; t += STEP) {
    const { motion, lunge = null } = at(t)
    const speed = length(motion)
    const long = stepLength(Math.max(speed, 0.3))
    feet = add(feet, scale(motion, STEP))
    steps += (speed * STEP) / long
    gait.update({ feet, yaw: 0, motion, grounded: true, stride: { count: Math.floor(steps), progress: steps % 1, length: long }, footing: () => 0, lunge }, STEP)
    const now = { left: gait.foot('left').at, right: gait.foot('right').at }
    for (const side of SIDES) if (before) fastest[side] = Math.max(fastest[side], distance(now[side], before[side]) / STEP)
    before = now
  }
  return fastest
}
interface Flying { readonly at: Vec3; readonly speed: Vec3; readonly lifted: number }
/** Flat stones, with ground between them. */
const STONES: Footing = (x, z) => ((Math.floor(x / 0.45) + Math.floor(z / 0.6)) % 2 === 0 ? 0.12 : 0)
/** By how much a foot that is on its way changes its speed within one step at most, m/s. One that lands stops at once. */
const worstJolt = (seconds: number, at: (t: number) => Moment): number => {
  const gait = new Gait()
  let [feet, steps, worst] = [STILL, 1.5, 0]
  let before: Readonly<Partial<Record<Side, Flying>>> = {}
  for (let t = 0; t < seconds; t += STEP) {
    const { motion } = at(t)
    const speed = length(motion)
    const long = stepLength(Math.max(speed, 0.3))
    feet = add(feet, scale(motion, STEP))
    steps += (speed * STEP) / long
    gait.update({ feet, yaw: 0, motion, grounded: true, stride: { count: Math.floor(steps), progress: steps % 1, length: long }, footing: STONES, lunge: null }, STEP)
    const now = (side: Side, last: Flying | undefined): Flying => {
      const { at, lifted } = gait.foot(side)
      const speed = last ? scale(sub(at, last.at), 1 / STEP) : STILL
      if (last && last.lifted > 0 && lifted > 0) worst = Math.max(worst, distance(speed, last.speed))
      return { at, lifted, speed }
    }
    before = { left: now('left', before.left), right: now('right', before.right) }
  }
  return worst
}
/** Gets faster and slower like the player. */
const speedAt = (t: number, speed: number): number => speed * (1 - Math.exp(-10 * t))

describe('feet do not jump', () => {
  const bent = { side: 'left', by: vec3(0, 0, -0.5), both: vec3(0, 0, -0.4) } as const

  it('when a walk begins in the middle of a step, also of somebody who bends down', () => {
    for (const speed of PACES) for (const lunge of [null, bent]) for (let count = 0; count < 2; count += 0.05) {
      const { left, right } = fastestFeet(1.6, (t) => ({ motion: vec3(0, 0, t < 1 ? 0 : -speedAt(t - 1, speed)), lunge }), count)
      expect(Math.max(left, right), `${speed} m/s after ${count.toFixed(2)} steps${lunge ? ', bent' : ''}`).toBeLessThan(fastestFor(speed, lunge))
    }
  })

  it('when a trunk stops somebody, or they slide along it', () => {
    for (const speed of PACES) for (const after of [STILL, vec3(speed, 0, 0), vec3(0, 0, speed)]) for (let hit = 1; hit < 1.8; hit += 0.03) {
      const { left, right } = fastestFeet(2.6, (t) => ({ motion: t < hit ? vec3(0, 0, -speedAt(t, speed)) : after }))
      expect(Math.max(left, right), `${speed} m/s, on with ${after.x}, ${after.z} after ${hit.toFixed(2)} s`).toBeLessThan(fastestFor(speed))
    }
  })

  it('from one way to another when somebody turns at once between stones: feet have weight', () => {
    // No faster than this, m/s in one step, a leg gets its foot onto the new way. Without weight a foot did it twice as fast.
    const MOST = 9
    const turned = (speed: number, angle: number): Vec3 => vec3(Math.sin(angle) * speed, 0, -Math.cos(angle) * speed)
    for (const speed of PACES) for (const angle of [-2.4, -1.2, 1.2, 2.4]) for (let turns = 1; turns < 1.8; turns += 0.05) {
      const jolt = worstJolt(2.4, (t) => ({ motion: turned(speedAt(t, speed), t < turns ? 0 : angle) }))
      expect(jolt, `${speed} m/s, turned by ${angle} after ${turns.toFixed(2)} s`).toBeLessThan(MOST)
    }
  })

  it('when a stone lifts the body in one step, and it is in the air for a moment', () => {
    const [EDGE, SPEED, LONG] = [0.27, 1.8, 0.75]
    for (let lifted = 20; lifted < 60; lifted += 3) {
      const gait = new Gait()
      let before: Readonly<Record<Side, Vec3>> | null = null
      for (let i = 0; i < 90; i++) {
        const [z, y] = [-SPEED * STEP * i, i < lifted ? 0 : EDGE]
        const steps = (SPEED * STEP * i) / LONG
        gait.update({
          feet: vec3(0, y, z), yaw: 0, motion: vec3(0, 0, -SPEED), grounded: i < lifted || i > lifted + 2, stride: { count: Math.floor(steps), progress: steps % 1, length: LONG },
          footing: (_, at) => (at < -SPEED * STEP * lifted ? EDGE : 0), lunge: null,
        }, STEP)
        const now = { left: gait.foot('left').at, right: gait.foot('right').at }
        for (const side of SIDES) if (before) expect((now[side].y - before[side].y) / STEP, `${side}, ${i - lifted} steps after it, lifted after ${lifted}`).toBeLessThan(9)
        before = now
      }
    }
  })

  it('when no time passes between two pictures: nothing moves', () => {
    const gait = new Gait()
    const feetOf = (): readonly Vec3[] => SIDES.map((side) => gait.foot(side).at)
    for (let t = 0; t < 3; t += STEP) {
      const steps = 1.5 + (1.05 * t) / stepLength(1.05)
      const walk = { feet: vec3(0, 0, -1.05 * t), yaw: 0, motion: vec3(0, 0, -1.05), grounded: true, stride: { count: Math.floor(steps), progress: steps % 1, length: stepLength(1.05) }, footing: () => 0, lunge: null }
      gait.update(walk, STEP)
      const before = feetOf()
      gait.update(walk, 0)
      feetOf().forEach((at, i) => expect(distance(at, before[i]!), `after ${t.toFixed(2)} s`).toBeLessThan(1e-6))
    }
  })

  it('when the body straightens up while a foot is on its way', () => {
    const lunge = { side: 'left', by: vec3(0, 0, -0.3), both: vec3(0, 0, -0.1) } as const
    for (let until = STEP; until < 0.6; until += STEP) {
      expect(fastestFeet(until + 0.8, (t) => ({ motion: STILL, lunge: t < until ? lunge : null })).left, `bent for ${until.toFixed(2)} s`).toBeLessThan(3.5)
    }
  })

  it('when the body gets onto an edge at once in the middle of a kick', () => {
    const gait = new Gait()
    const EDGE = 0.2
    const heights = Array.from({ length: 60 }, (_, i) => {
      const y = i < 20 ? 0 : EDGE
      gait.update({ feet: vec3(0, y, 0), yaw: 0, motion: STILL, grounded: true, stride: { count: 1, progress: 0.5, length: 0.7 }, footing: () => y, lunge: null, kick: i < 5 ? null : { side: 'right', onto: null } }, STEP)
      return gait.foot('right').at.y
    })
    heights.slice(1).forEach((height, i) => expect(Math.abs(height - heights[i]!) / STEP).toBeLessThan(6))
    expect(heights.at(-1)).toBeCloseTo(EDGE, 1)
  })
})

it.each([['left', 'right'], ['right', 'left']] as const)('somebody who bends down never has both feet behind, also when the foot in front changes: %s, %s', (first, second) => {
  const gait = new Gait()
  const lunge = (side: Side): Lunge => ({ side, by: vec3(0, 0, -0.5), both: vec3(0, 0, -0.4) })
  const stand = (seconds: number, side: Side, seen: () => void): void => {
    for (let t = 0; t < seconds; t += STEP) {
      gait.update({ feet: STILL, yaw: 0, motion: STILL, grounded: true, stride: { count: 1, progress: 0.5, length: 0.7 }, footing: () => 0, lunge: lunge(side) }, STEP)
      seen()
    }
  }
  const furthest = (): number => Math.min(...SIDES.map((side) => gait.foot(side).at.z))
  stand(1, first, () => undefined)
  stand(1, second, () => expect(furthest()).toBeLessThan(-0.44))
  expect(gait.foot(second).at.z).toBeLessThan(gait.foot(first).at.z - 0.4)
})

it('somebody who creeps along and bends down puts a foot forward at once, not with the next long step', () => {
  for (const progress of [0, 0.3, 0.6, 0.9]) {
    const gait = new Gait()
    const speed = 0.3
    const lunge: Lunge = { side: 'left', by: vec3(0, 0, -0.5), both: vec3(0, 0, -0.4) }
    const walkOn = (seconds: number, bends: boolean, from: number): number => {
      let z = from
      for (let t = 0; t < seconds; t += STEP) {
        z -= speed * STEP
        const steps = progress + 2 - z / 0.3
        const stride = { count: Math.floor(steps), progress: steps % 1, length: 0.3 }
        gait.update({ feet: vec3(0, 0, z), yaw: 0, motion: vec3(0, 0, -speed), grounded: true, stride, footing: () => 0, lunge: bends ? lunge : null }, STEP)
      }
      return z
    }
    const middle = walkOn(0.6, true, walkOn(2, false, 0))
    expect(Math.min(...SIDES.map((side) => gait.foot(side).at.z)), `begins at ${progress}`).toBeLessThan(middle - 0.35)
  }
})
