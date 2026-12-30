import { beforeAll, describe, expect, it } from 'vitest'
import { dot, length, sub } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { KICK } from '../src/player/kick'
import type { FigurePose, Side } from '../src/player/skeleton'
import { gapTo, growForest, kicked, landing, otherThan, stoneOf, tipOf, YAW, type Moment } from './kickScene'
import { ofType } from './session'
import { place } from './weight'

beforeAll(growForest, 60_000)

/** How far the boot goes on after it has landed, metres. */
const furtherOf = (moments: readonly Moment[]): number => {
  const { pose, swing } = landing(moments)
  const { side } = swing!
  return Math.max(...moments.filter((now) => now.swing && now.swing.time > KICK.lands).map((now) => dot(sub(tipOf(now.pose, side), tipOf(pose, side)), aheadOf(YAW))))
}
const speedsOf = (moments: readonly Moment[], bone: Parameters<FigurePose['get']>[0]) =>
  moments.slice(1).map(({ time, swing, pose }, i) => ({ time, swing, speed: length(sub(place(pose, bone), place(moments[i]!.pose, bone))) / STEP }))

describe('kicks in the forest', () => {
  it.each([3, 10, 35])('the toe cap meets a stone of %i kg when it begins to move', (mass) => {
    const stone = stoneOf(mass)
    const moments = kicked({ stone })
    const moment = landing(moments)
    expect(ofType(moment.events, 'strike')[0]).toMatchObject({ target: { type: 'item', id: stone.id } })
    // It depends a little on which stone of the forest weighs so much.
    expect(Math.abs(gapTo(stone, moment, moment.swing!.side))).toBeLessThan(0.055)
  })

  it('a heavy stone stops the boot, a light one does not', () => {
    const [light, heavy] = [3, 35].map((mass) => furtherOf(kicked({ stone: stoneOf(mass) })))
    expect(light).toBeGreaterThan(0.16)
    // This one too depends a little on which stone of the forest it is.
    expect(heavy).toBeLessThan(0.12)
  })

  it('a heavy stone stops the boot of somebody who turns to it after the key was pressed, too', () => {
    const stone = stoneOf(35)
    const moments = kicked({ stone, walk: { yaw: YAW + 1.2 } }, (time) => ({ yaw: time < 0.05 ? YAW + 1.2 : YAW }))
    expect(moments.flatMap(({ events }) => ofType(events, 'strike'))).toHaveLength(1)
    expect(furtherOf(moments)).toBeLessThan(0.08)
  })

  it('takes the leg on the side of the thing', () => {
    const sideFor = (aside: number): Side => landing(kicked({ stone: stoneOf(4), aside })).swing!.side
    expect([sideFor(0.2), sideFor(0), sideFor(-0.2)]).toEqual(['right', 'right', 'left'])
  })

  it('ends without a jump and hits nothing when the player crouches in the middle of it', () => {
    const stone = stoneOf(4)
    for (const from of [0.05, 0.15, 0.25]) {
      const moments = kicked({ stone }, (time) => ({ crouch: time > from }))
      expect(moments.flatMap(({ events }) => ofType(events, 'strike'))).toHaveLength(0)
      expect(moments.find(({ time }) => time > from + 0.2)!.swing).toBeNull()
      // Those who crouch without a kick go down as fast as this. How far the boot has come by then depends a little on the stone.
      const { side } = moments[0]!.swing!
      const limits = [[`${side}:foot`, 10], [`${otherThan(side)}:foot`, 2.5], ['pelvis', 5]] as const
      for (const [bone, most] of limits) for (const { time, speed } of speedsOf(moments, bone)) expect(speed, `${bone} after ${time.toFixed(2)} s`).toBeLessThan(most)
    }
  })
})
