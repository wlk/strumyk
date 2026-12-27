import { beforeAll, describe, expect, it } from 'vitest'
import { STEP } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import type { Side } from '../src/player/skeleton'
import { growForest, kicked, LAST_STEP, otherThan, PACES, SECONDS, slidingOf } from './kickScene'
import { ofType } from './session'
import { place } from './weight'

beforeAll(growForest, 60_000)

describe('the leg that stands during a kick', () => {
  it.each([['stands', {}, 0.4], ...PACES.map(([name, walk]) => [`walks ${name}`, walk, 1] as const)] as const)('somebody who %s is only heard when a foot comes down', (_, walk, before) => {
    // Everybody goes on from there.
    const moments = kicked({ walk, before }, () => ({ forward: 1 }))
    const heard = moments.flatMap(({ events, time }) => ofType(events, 'step').map(() => time))
    const [last] = heard.filter((time) => time > LAST_STEP)
    expect(last).toBeGreaterThan(SECONDS - 2 * STEP)
    expect(last).toBeLessThan(SECONDS + 2 * STEP)
    expect(heard.filter((time) => time <= LAST_STEP).length).toBeLessThanOrEqual(1)
    // Then the other leg takes the next step.
    const { side } = moments[0]!.swing!
    const height = (each: Side): number => place(moments.at(-1)!.pose, `${each}:foot`).y
    expect(height(otherThan(side))).toBeGreaterThan(height(side) + 0.03)
  })

  const [SLOWLY, WALK, RUN] = PACES.map(([, walk]) => walk) as [Partial<MoveIntent>, Partial<MoveIntent>, Partial<MoveIntent>]
  it.each([
    ['stands and walks on', {}, 0.4, WALK], ['stands and runs', {}, 0.4, RUN], ['has just set off', WALK, 0.08, WALK], ['sneaks and then runs', SLOWLY, 1, RUN],
    ['walks and then runs', WALK, 1, RUN], ['walks and stops', WALK, 1, {}], ['runs and turns back', RUN, 1.1, { forward: -1 }], ['stands and goes back', {}, 0.4, { forward: -1 }],
    ['stands and goes to the side', {}, 0.4, { right: 1 }], ['walks and goes to the side', WALK, 1, { right: -1 }], ['walks a little further and goes to the side', WALK, 1.1, { right: -1 }], ['walks and goes to the other side', WALK, 0.9, { right: 1 }],
  ] as const)('one foot stays below the body of somebody who %s meanwhile', (_, walk, before, then) => {
    const moments = kicked({ walk, before }, () => then)
    const other = otherThan(moments[0]!.swing!.side)
    const swinging = moments.filter(({ swing }) => swing && swing.time > LAST_STEP)
    for (const { time, speed } of slidingOf(swinging, other)) expect(speed, `after ${time.toFixed(2)} s`).toBeLessThan(0.1)
    for (const { time, feet, pose } of swinging) {
      const { x, z } = place(pose, `${other}:foot`)
      expect(Math.hypot(x - feet.x, z - feet.z), `after ${time.toFixed(2)} s`).toBeLessThan(0.45)
    }
  })
})
