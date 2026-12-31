import { beforeAll, describe, expect, it } from 'vitest'
import { distance } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { SIDES } from '../src/player/skeleton'
import { beyondLimits, jointsOf, LIMITS } from './anatomy'
import { fasterThanPeople } from './bodyWatch'
import { EAST, walkScene, type Moment } from './walkScene'

beforeAll(loadRapier)

/** Remembers of every joint by how much it went too far at most, or was too fast. */
const watchJoints = (before: Moment) => {
  let { pose: last } = before
  const worst = new Map<string, readonly [number, string]>()
  const seen = (when: string) => ({ pose, time }: Moment): void => {
    const note = (what: string, by: number, how: string): void => { if (by > (worst.get(what)?.[0] ?? 0)) worst.set(what, [by, `${what} ${how} (${when} ${time.toFixed(2)} s)`]) }
    for (const side of SIDES) {
      const joints = jointsOf(pose, side)
      for (const [joint, by] of beyondLimits(joints)) note(joint, by, `${joints[joint].toFixed(2)}, not within ${LIMITS[joint].join(' to ')}, ${side}`)
      for (const [bone, by] of fasterThanPeople(last, pose, side)) note(`${bone} turns`, by, `faster by ${by.toFixed(1)} radians a second, ${side}`)
    }
    last = pose
  }
  return { seen, faults: () => [...worst.values()].map(([, what]) => what) }
}

/** Whoever gets down and sets off in the same moment is in between for so long, seconds: that counts in `naturalBody.test.ts`. */
const GETTING_DOWN = 0.9
/** What people do every day: none of it needs a joint to go further than it can. */
const DAILY: readonly (readonly [string, Partial<MoveIntent>])[] = [
  ['stands', {}], ['walks', { forward: 1 }], ['walks slowly', { forward: 1, slow: true }], ['runs', { forward: 1, run: true }], ['walks backwards', { forward: -1 }], ['walks to the side', { right: 1 }],
  ['walks ahead and to the side', { forward: 1, right: -1 }], ['crouches', { crouch: true }], ['walks crouched', { forward: 1, crouch: true }], ['walks crouched backwards', { forward: -1, crouch: true }], ['walks crouched to the side', { right: 1, crouch: true }],
]
/** Metres up for every metre ahead of somebody who looks along the slope, and to their right for somebody who looks across it. */
const GROUNDS = [['on level ground', 0, EAST], ['up a slope', 0.35, EAST], ['down a slope', -0.35, EAST], ['along a slope', 0.35, 0]] as const

describe.each(GROUNDS)('somebody %s', (_, slope, yaw) => {
  it.each(DAILY)('who %s bends every joint only as far as people can, and none faster, on the way there and back as well', (_, intent) => {
    const scene = walkScene({ groundAt: (ahead) => ahead * slope })
    scene.look.yaw = yaw
    const start = scene.go(0.5)
    const { seen, faults } = watchJoints(intent.crouch && (intent.forward || intent.right) ? scene.go(GETTING_DOWN, intent) : start)
    scene.go(2.5, intent, seen('for'))
    scene.go(0.8, {}, seen('stopped for'))
    expect(faults()).toEqual([])
  })
})

describe('somebody who crouches in a ditch, or beside a bank,', () => {
  /** Metres up for every metre away from the middle. */
  const STEEP = [0.8, 1, 1.2] as const
  it.each([
    ['in a ditch', (aside: number) => Math.abs(aside)], ['with a bank to the right', (aside: number) => Math.max(0, aside)], ['with a bank to the left', (aside: number) => Math.max(0, -aside)],
  ] as const)('%s, does not sit on a foot that is up there', (_, shape) => {
    for (const steep of STEEP) {
      const scene = walkScene({ groundAt: (aside) => shape(aside) * steep })
      scene.look.yaw = 0
      const { seen, faults } = watchJoints(scene.go(0.5))
      let closest = Infinity
      scene.go(1.6, { crouch: true }, (moment) => {
        seen('for')(moment)
        for (const side of SIDES) closest = Math.min(closest, distance(moment.pose.get(`${side}:thigh`)!.position, moment.pose.get(`${side}:foot`)!.position))
      })
      scene.go(0.8, {}, seen('up again for'))
      expect(faults(), `${steep} m up for every metre`).toEqual([])
      expect(closest, `metres between a hip and its ankle, ${steep} m up for every metre`).toBeGreaterThan(0.25)
    }
  })
})

describe('somebody who turns the view as fast as a mouse goes', () => {
  /** Radians per second, and how far it goes: beyond what is behind the hips, which cannot follow at once. */
  const FLICKS = [12, 20, 30, 45] as const
  const FAR = [1.5, 2.5, 3.14, 4.5, 6.28, 12] as const
  /**
   * What goes along with the view may be faster than people by as much as that is, and a head by about twice as much, while the chest below it comes round
   * the other way: radians per second. But nothing changes sides from one picture to the next.
   */
  const fastestFor = (quick: number): number => 10 + 2.2 * quick
  it.each([['stands', {}], ['walks', { forward: 1 }], ['walks to the side', { right: 1 }], ['walks backwards', { forward: -1 }], ['crouches', { crouch: true }]] as const)('and %s does not flip round', (_, intent) => {
    for (const quick of FLICKS) for (const far of FAR) for (const way of [1, -1]) {
      const scene = walkScene()
      let before = scene.go(0.8, intent)
      const from = scene.look.yaw
      for (let t = STEP; t < 1; t += STEP) {
        scene.look.yaw = from + way * Math.min(far, quick * t)
        const now = scene.go(STEP, intent)
        for (const side of SIDES) for (const [bone, by] of fasterThanPeople(before.pose, now.pose, side)) expect(by, `${bone}, ${way * far} rad with ${quick} rad/s, after ${t.toFixed(2)} s`).toBeLessThan(fastestFor(quick))
        before = now
      }
    }
  })
})
