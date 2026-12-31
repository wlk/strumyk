import { describe, expect, it } from 'vitest'
import { quatInverse, quatMultiply, quatFromYaw, vec3, type Quat, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { SIDES, type BonePose } from '../src/player/skeleton'
import { NOT_TURNED, reachWith, turnToward, twistedOn, type Turned } from '../src/player/trunk'

const chest: BonePose = { position: vec3(0, 1.13, 0), rotation: quatFromYaw(0) }
/** By how much something has turned, radians. */
const turned = (from: Quat, to: Quat): number => {
  const { x, y, z, w } = quatMultiply(quatInverse(from), to)
  return 2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w))
}

describe('the chest of somebody who reaches for something', () => {
  it('goes along with the hand', () => {
    for (const side of SIDES) expect(turned(chest.rotation, reachWith(chest, side, vec3(0, 0.3, -0.7), 1).rotation), side).toBeGreaterThan(0.3)
  })

  it('does not jump when the thing passes behind the other shoulder', () => {
    // Somebody walks past it, or turns around: the thing goes once around the body, sometimes exactly opposite to the shoulder that reaches for it.
    for (const side of SIDES) for (const height of [0.5, 1.4, 1.6, 1.64, 1.7]) {
      let last: BonePose | null = null
      for (let angle = 0; angle < 2 * Math.PI; angle += 3 * STEP) {
        const now = reachWith(chest, side, vec3(0.8 * Math.sin(angle), height, 0.8 * Math.cos(angle)), 1)
        // Radians per second, while the thing goes around with 3.
        if (last) expect(turned(last.rotation, now.rotation) / STEP, `${side}, height ${height}, at ${angle.toFixed(2)}`).toBeLessThan(8)
        last = now
      }
    }
  })
})

describe('the chest of somebody who bends down', () => {
  /** A back that leans by `far` radians toward a place that is so far round to the left of the view, radians. */
  const bentTo = (far: number, left: number): Vec3 => vec3(-Math.sin(far) * Math.sin(left), Math.cos(far), -Math.sin(far) * Math.cos(left))
  /** How far the chest turns altogether, radians, and how far it is turned in the end. */
  const follow = (at: (time: number) => Vec3): { readonly way: number; readonly end: number } => {
    let [turned, way]: [Turned, number] = [NOT_TURNED, 0]
    for (let time = 0; time < 2; time += STEP) {
      const now = turnToward(turned, at(time), 0, 0, STEP)
      way += Math.abs(now.chest - turned.chest)
      turned = now
    }
    return { way, end: turned.chest }
  }

  it('turns toward the place, to whichever side that is', () => {
    for (const left of [1.3, -1.3]) expect(follow(() => bentTo(0.6, left)).end * Math.sign(left)).toBeGreaterThan(0.3)
  })

  it('does not turn to and fro when the place is right beside them, and they move a little', () => {
    const wavering = (time: number): number => 0.12 * Math.sin(20 * time)
    for (const side of [1, -1]) {
      expect(follow((time) => bentTo(0.6, side * (Math.PI / 2 + wavering(time)))).way, 'the place goes by').toBeLessThan(3)
      // From some point on, a back that leans back is no longer one that is only not quite upright.
      expect(follow((time) => bentTo(0.75 + wavering(time), side * 1.9)).way, 'the back leans further and less far').toBeLessThan(3)
    }
  })
})

describe('the chest of somebody whose view is suddenly elsewhere', () => {
  it('goes along with it, as far as a back can be twisted', () => {
    for (const to of [0.4, -0.9]) expect(twistedOn(twistedOn(null, 0, STEP), to, STEP).by).toBeCloseTo(to)
    for (const side of [1, -1]) for (const to of [2, 3]) expect(twistedOn(twistedOn(null, 0, STEP), side * to, STEP).by * side, `to ${side * to}`).toBeCloseTo(1.1)
  })

  it('comes round by the front when the view has passed behind the hips, however far it went in one picture', () => {
    for (const side of [1, -1]) for (const [from, to] of [[2, -2], [2.4, -2.4], [3, -3], [1.8, -1.6]] as const) {
      let twist = twistedOn(null, side * from, STEP)
      const steps: number[] = []
      for (let time = 0; time < 1; time += STEP) {
        const now = twistedOn(twist, side * to, STEP)
        steps.push(Math.abs(now.by - twist.by))
        twist = now
      }
      // 12 radians per second.
      expect(Math.max(...steps), `from ${side * from} to ${side * to}`).toBeLessThan(0.2)
      if (to > -2.6) expect(twist.by * side).toBeCloseTo(-1.1)
    }
  })
})
