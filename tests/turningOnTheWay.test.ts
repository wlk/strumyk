import { beforeAll, describe, expect, it } from 'vitest'
import { add, clamp, distance, rotate, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import { SIDES, TOES, type Side } from '../src/player/skeleton'
import { directionOf } from './bones'
import { EAST, solePoints, walkScene, type Moment, type WalkScene } from './walkScene'

beforeAll(loadRapier)

const PACES: readonly (readonly [string, Partial<MoveIntent>])[] = [
  ['stands', {}], ['sneaks', { forward: 1, slow: true }], ['walks', { forward: 1 }], ['runs', { forward: 1, run: true }],
]
/** Radians, and how fast the head turns, radians per second: a mouse is quick. */
const TURNS = [Math.PI / 2, -Math.PI / 2, 2.4, Math.PI, -Math.PI] as const
const RATES = [5, 15] as const
/** Somebody who is spun around in the middle of a step does not reach the ground for a moment, metres. */
const HANGING = { 5: 0.04, 15: 0.08 } as const satisfies Record<(typeof RATES)[number], number>
/** Thighs turn in the hip and feet against the shin, together about this far: radians. */
const TWISTED = 1.2

/** The joint of the toes on the ground: a foot turns around it. */
const ballOf = ({ pose }: Moment, side: Side): Vec3 => { const { position, rotation } = pose.get(`${side}:foot`)!; return add(position, rotate(rotation, vec3(0, -0.1, -TOES.ahead))) }

/** Somebody who turns at any moment of a step. */
const turnAround = (intent: Partial<MoveIntent>, seen: (scene: WalkScene, moment: Moment, before: Moment, when: string, rate: (typeof RATES)[number]) => void): void => {
  for (const turn of TURNS) for (const rate of RATES) for (let late = 0; late < 0.8; late += 0.16) {
    const scene = walkScene()
    let before = scene.go(1 + late, intent)
    for (let time = 0; time < 1.4; time += STEP) {
      scene.look.yaw += clamp(EAST + turn - scene.look.yaw, -rate * STEP, rate * STEP)
      const moment = scene.go(STEP, intent)
      seen(scene, moment, before, `turns by ${turn.toFixed(1)} with ${rate} a second after ${late.toFixed(2)}, at ${time.toFixed(2)} s`, rate)
      before = moment
    }
  }
}

describe.each(PACES)('somebody who %s and turns at once', (_, intent) => {
  it('does not twist the legs further than people can', () => {
    turnAround(intent, (_scene, { pose }, _before, when) => {
      for (const side of SIDES) expect(Math.abs(turnBetween(directionOf(pose, 'pelvis'), directionOf(pose, `${side}:foot`))), `${side}, ${when}`).toBeLessThan(TWISTED)
    })
  })

  it('stands on the ground, and turns a foot around its ball', () => {
    turnAround(intent, (scene, moment, before, when, rate) => {
      for (const side of SIDES) {
        const [ball, was] = [ballOf(moment, side), ballOf(before, side)]
        const speed = distance(ball, was) / STEP
        // Both on the ground: then the foot is not on its way, or has just left. That of a runner is still quick when it comes down, and turns
        // with hips that faced the way they still ran while the view was round already.
        if (scene.gapBelow(ball) < 0.004 && scene.gapBelow(was) < 0.004) expect(speed, `${side} slides, ${when}`).toBeLessThan(intent.run ? 1.7 : 1.2)
        if (speed < 0.05) expect(Math.min(...solePoints(moment, side).map(scene.gapBelow)), `${side} above the ground, ${when}`).toBeLessThan(HANGING[rate])
      }
    })
  })
})

/** Keys that are held down: forward and to the right. */
const KEYS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const
/** A foot that far above the ground does not carry anybody, metres. No step takes longer than this many seconds, even if its way changes. */
const [ALOFT, STEP_TAKES] = [0.045, 0.85]

describe('somebody who runs one way, and walks another way from one moment to the next', () => {
  it.each(KEYS)('%s ahead and %s to the right: no foot hangs in the air until it is its turn again', (forward, right) => {
    for (const [ahead, aside] of KEYS) for (let late = 0; late < 0.6; late += 0.1) {
      const scene = walkScene()
      const hangs = { left: 0, right: 0 }
      const watch = (moment: Moment): void => {
        for (const side of SIDES) {
          hangs[side] = Math.min(...solePoints(moment, side).map(scene.gapBelow)) > ALOFT ? hangs[side] + STEP : 0
          expect(hangs[side], `${side}, then ${ahead} ahead and ${aside} to the right, after ${late.toFixed(1)} s, at ${moment.time.toFixed(2)} s`).toBeLessThan(STEP_TAKES)
        }
      }
      scene.go(0.8 + late, { forward, right, run: true })
      scene.go(1.6, { forward: ahead, right: aside }, watch)
    }
  })
})
