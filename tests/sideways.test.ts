import { beforeAll, describe, expect, it } from 'vitest'
import { dot, normalize, rotate, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { aheadOf, rightOf } from '../src/player/head'
import type { MoveIntent } from '../src/player/player'
import { SIDES, type Bone, type FigurePose, type Side } from '../src/player/skeleton'
import { EAST, walkScene, type Moment, type WalkScene } from './walkScene'

beforeAll(loadRapier)

/** Keys that are held, and where that leads, seen from the view: radians to the left. */
const WAYS: readonly (readonly [string, Partial<MoveIntent>, number])[] = [
  ['to the right', { right: 1 }, -Math.PI / 2], ['to the left', { right: -1 }, Math.PI / 2],
  ['ahead and to the right', { forward: 1, right: 1 }, -Math.PI / 4], ['ahead and to the left', { forward: 1, right: -1 }, Math.PI / 4],
  ['back and to the right', { forward: -1, right: 1 }, -3 * Math.PI / 4], ['back and to the left', { forward: -1, right: -1 }, 3 * Math.PI / 4],
  ['back', { forward: -1 }, Math.PI], ['slowly to the right', { right: 1, slow: true }, -Math.PI / 2], ['slowly back and to the left', { forward: -1, right: -1, slow: true }, 3 * Math.PI / 4],
]
const TO_THE_SIDE = WAYS.filter(([, { forward }]) => !forward)
/** Legs that do not cross are at least this far apart, seen from the hips: metres between the ankles, and between the knees. */
const APART = { ankles: 0.06, knees: 0.08 } as const
/** Whoever changes their mind at once may set one foot nearly before the other for a moment, but not across it. */
const NOT_ACROSS = { ankles: 0.02, knees: 0.08 } as const
/** The hips of somebody on the way are turned no further away from it than this, and no back is twisted further: radians. */
const TURNED = { hips: 0.3, waist: 0.95, neck: 0.95 } as const
/** Nobody turns the hips further away from the view than this, radians: the way from one side to the other leads past the front. */
const BEHIND = 2.1
/** Whoever crouches cannot turn the hips all the way: the feet come this close to being across, metres. Before, it was 0.38. */
const CROUCHED_ACROSS = 0.1
/** A sharp turn on the way costs one step across at most: seconds, a little more than a step takes. */
const ONE_STEP = 0.5
/**
 * Pictures per second: a slow phone, the steps of the simulation, and a fast screen. Keys are held for whole parts of `BEAT`, seconds:
 * only then every rate shows the very same walk, with pictures and steps that end together.
 */
const RATES = [30, 60, 144] as const
const BEAT = 1 / 6
/** Hips that face the same way at every rate differ by less than this, radians. Forward and backward are half a circle apart. */
const SAME_WAY = 0.5
/** The view of a mouse turns at once. The hips follow, but never faster than this: radians per second. */
const FASTEST_HIPS = 24

const level = ({ x, z }: Vec3): Vec3 => normalize(vec3(x, 0, z))
const directionOf = (pose: FigurePose, bone: Bone): number => { const ahead = rotate(pose.get(bone)!.rotation, vec3(0, 0, -1)); return Math.atan2(-ahead.x, -ahead.z) }
/** How far the right leg is to the right of the left one at this joint, seen from the hips: metres. */
const apartAt = (pose: FigurePose, bone: 'foot' | 'shin'): number =>
  dot(sub(pose.get(`right:${bone}`)!.position, pose.get(`left:${bone}`)!.position), level(rotate(pose.get('pelvis')!.rotation, vec3(1, 0, 0))))
const expectUncrossed = ({ pose, time }: Moment, when: string, least: typeof APART | typeof NOT_ACROSS = APART): void => {
  expect(apartAt(pose, 'foot'), `ankles, ${when} at ${time.toFixed(2)} s`).toBeGreaterThan(least.ankles)
  expect(apartAt(pose, 'shin'), `knees, ${when} at ${time.toFixed(2)} s`).toBeGreaterThan(least.knees)
}
/** The first foot that leaves the ground. */
const firstToStep = (scene: WalkScene, intent: Partial<MoveIntent>): Side | null => {
  let first: Side | null = null
  scene.go(1, intent, ({ pose }) => { first ??= SIDES.find((side) => scene.gapBelow(pose.get(`${side}:foot`)!.position) > 0.12) ?? null })
  return first
}

describe.each(WAYS)('somebody who walks %s', (_, intent, way) => {
  it('never crosses the legs: not on the way, and not while coming to rest', () => {
    const scene = walkScene()
    scene.go(2.6, intent, (moment) => expectUncrossed(moment, 'on the way'))
    scene.go(2, {}, (moment) => expectUncrossed(moment, 'coming to rest'))
  })

  it('turns the hips toward the way and looks over the shoulder, with a back that is twisted no further than people can', () => {
    const scene = walkScene()
    scene.go(1.2, intent)
    scene.go(1.6, intent, ({ pose, time }) => {
      const [hips, chest] = [directionOf(pose, 'pelvis'), directionOf(pose, 'chest')]
      const off = turnBetween(hips, EAST + way)
      // Whoever goes back walks backwards: then the hips are turned away from the way.
      expect(Math.min(Math.abs(off), Math.PI - Math.abs(off)), `hips at ${time.toFixed(2)} s`).toBeLessThan(TURNED.hips)
      expect(Math.abs(turnBetween(hips, chest)), `waist at ${time.toFixed(2)} s`).toBeLessThan(TURNED.waist)
      expect(Math.abs(turnBetween(chest, EAST)), `neck at ${time.toFixed(2)} s`).toBeLessThan(TURNED.neck)
    })
  })

  it('faces the view again afterwards, with the feet side by side', () => {
    const scene = walkScene()
    scene.go(2.3, intent)
    const { pose } = scene.go(2.5)
    expect(Math.abs(turnBetween(directionOf(pose, 'pelvis'), EAST))).toBeLessThan(0.2)
    const between = sub(pose.get('right:foot')!.position, pose.get('left:foot')!.position)
    expect(dot(between, rightOf(EAST))).toBeGreaterThan(0.14)
    expect(Math.abs(dot(between, aheadOf(EAST)))).toBeLessThan(0.08)
  })
})

describe('somebody who crouches and walks to the side', () => {
  it.each([1, -1])('turns the hips there as well, and has the legs no further across than the width of a boot: to side %i', (side) => {
    const scene = walkScene()
    scene.go(1, { right: side, crouch: true })
    scene.go(2, { right: side, crouch: true }, ({ pose, time }) => {
      // A back that is bent that far keeps the hips from turning all the way.
      expect(Math.abs(turnBetween(EAST, directionOf(pose, 'pelvis'))), `hips at ${time.toFixed(2)} s`).toBeGreaterThan(0.9)
      expect(apartAt(pose, 'foot'), `ankles at ${time.toFixed(2)} s`).toBeGreaterThan(-CROUCHED_ACROSS)
    })
  })
})

describe.each(TO_THE_SIDE)('somebody who sets off %s', (_, intent) => {
  it('does so with the foot of that side', () => {
    expect(firstToStep(walkScene(), intent)).toBe(intent.right! > 0 ? 'right' : 'left')
  })

  it('does so with that foot after a walk as well, whichever foot came down last', () => {
    for (const seconds of [1, 1.2, 1.4, 1.6]) {
      const scene = walkScene()
      scene.go(seconds, { forward: 1 })
      scene.go(1.5)
      expect(firstToStep(scene, intent), `after ${seconds} s`).toBe(intent.right! > 0 ? 'right' : 'left')
    }
  })
})

describe('somebody who changes the way at once', () => {
  const CHANGES: readonly (readonly [string, Partial<MoveIntent>, Partial<MoveIntent>])[] = [
    ['right, then left', { right: 1 }, { right: -1 }], ['left, then right', { right: -1 }, { right: 1 }],
    ['to the right, then back and to the right', { right: 1 }, { forward: -1, right: 1 }], ['back, then to the left', { forward: -1 }, { right: -1 }],
    ['ahead, then to the right', { forward: 1 }, { right: 1 }],
  ]
  it.each(CHANGES)('turns the hips past the front and never past the back: %s', (_, first, then) => {
    // From every part of a step.
    for (let late = 0; late < 0.5; late += 0.1) {
      const scene = walkScene()
      const seen = ({ pose, time }: Moment): void => expect(Math.abs(turnBetween(EAST, directionOf(pose, 'pelvis'))), `after ${late.toFixed(1)}, at ${time.toFixed(2)} s`).toBeLessThan(BEHIND)
      scene.go(1.2 + late, first, seen)
      scene.go(1.5, then, seen)
      scene.go(1.5, {}, seen)
    }
  })

  it.each([1, -1])('walks back the way they came, instead of turning round between the feet: to one side and back, %i', (side) => {
    for (let late = 0; late < 0.5; late += 0.1) {
      const scene = walkScene()
      const when = `after ${late.toFixed(1)} s`
      scene.go(1.2 + late, { right: side }, (moment) => expectUncrossed(moment, `on the way ${when}`))
      const hips = turnBetween(EAST, directionOf(scene.go(0).pose, 'pelvis'))
      scene.go(1.5, { right: -side }, (moment) => {
        expectUncrossed(moment, `on the way back ${when}`, NOT_ACROSS)
        // The hips stay where they were: nobody swings them through half a circle above feet that stand.
        expect(Math.abs(turnBetween(EAST + hips, directionOf(moment.pose, 'pelvis'))), `hips ${when}, at ${moment.time.toFixed(2)} s`).toBeLessThan(TURNED.hips)
      })
      scene.go(1.5, {}, (moment) => expectUncrossed(moment, `coming to rest ${when}`, NOT_ACROSS))
    }
  })

  it('leaves the legs uncrossed after a short step aside and back, however short', () => {
    for (const side of [1, -1]) for (const seconds of [0.1, 0.15, 0.2, 0.35, 0.5]) for (const rest of [0.1, 0.3, 0.5]) {
      const scene = walkScene()
      const when = `${seconds} s to ${side}, rest of ${rest} s`
      scene.go(seconds, { right: side }, (moment) => expectUncrossed(moment, `aside, ${when}`, NOT_ACROSS))
      scene.go(rest, {}, (moment) => expectUncrossed(moment, `resting, ${when}`, NOT_ACROSS))
      scene.go(seconds, { right: -side }, (moment) => expectUncrossed(moment, `back, ${when}`, NOT_ACROSS))
      scene.go(1.5, {}, (moment) => expectUncrossed(moment, `at rest, ${when}`, NOT_ACROSS))
    }
  })

  const SHARP: readonly (readonly [string, Partial<MoveIntent>, Partial<MoveIntent>])[] = [
    ['ahead, then to the left', { forward: 1 }, { right: -1 }], ['ahead, then to the right', { forward: 1 }, { right: 1 }],
    ['to the right, then ahead', { right: 1 }, { forward: 1 }], ['to the left, then ahead', { right: -1 }, { forward: 1 }],
  ]
  it.each(SHARP)('has the feet across for one step at most in a sharp turn: %s', (_, first, then) => {
    for (let late = 0; late < 0.4; late += 0.07) {
      const scene = walkScene()
      let across = 0
      scene.go(1.2 + late, first)
      scene.go(1.5, then, ({ pose }) => { if (apartAt(pose, 'foot') < 0) across += STEP })
      scene.go(1.2, {}, ({ pose }) => { if (apartAt(pose, 'foot') < 0) across += STEP })
      expect(across, `after ${late.toFixed(2)} s`).toBeLessThan(ONE_STEP)
    }
  })
})

describe('whoever draws a walker', () => {
  const KEYS: readonly Partial<MoveIntent>[] = [{ forward: 1 }, { forward: -1 }, { right: 1 }, { right: -1 }, { forward: -1, right: -1 }, { forward: 1, right: 1 }]
  // The body in the picture and the feet that leave marks are worked out apart, and so is everybody in the eyes of the others.
  it.each([1, -1])('sees them walk the same way round at every picture rate, forward or backward: to side %i in the end', (side) => {
    for (const first of KEYS) for (const then of KEYS) for (const beats of [1, 2, 5]) {
      const [slow, ...others] = RATES.map((rate) => {
        const scene = walkScene({ rate })
        scene.go(6 * BEAT, first)
        scene.go(beats * BEAT, then)
        return directionOf(scene.go(7 * BEAT, { right: side }).pose, 'pelvis')
      })
      for (const hips of others) expect(Math.abs(turnBetween(slow!, hips)), `${JSON.stringify(first)}, ${JSON.stringify(then)} for ${beats} beats`).toBeLessThan(SAME_WAY)
    }
  })
})

describe('somebody whose view turns at once', () => {
  const DOING: readonly (readonly [string, Partial<MoveIntent>])[] = [
    ['stands', {}], ['walks ahead', { forward: 1 }], ['walks to the right', { right: 1 }], ['walks back and to the left', { forward: -1, right: -1 }],
    ['runs', { forward: 1, run: true }],
  ]
  it.each(DOING)('turns the hips after it, and does not jerk them round: %s', (_, intent) => {
    for (const turn of [1.2, -1.5, 2.6, -3]) for (let late = 0; late < 0.4; late += 0.13) {
      const scene = walkScene()
      let before = directionOf(scene.go(1.2 + late, intent).pose, 'pelvis')
      scene.look.yaw += turn
      scene.go(1, intent, ({ pose, time }) => {
        const now = directionOf(pose, 'pelvis')
        expect(Math.abs(turnBetween(before, now)) / STEP, `turned by ${turn} after ${late.toFixed(2)}, at ${time.toFixed(2)} s`).toBeLessThan(FASTEST_HIPS)
        before = now
      })
    }
  })
})
