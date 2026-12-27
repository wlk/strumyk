import { describe, expect, it } from 'vitest'
import { dot, normalize, quatFromAxis, quatInverse, quatMultiply, rotate, sub, vec3, type Quat } from '../src/core/math'
import { SIDES, square, type Side } from '../src/player/skeleton'
import { comfortable, easedPole, handFrom, straightHand, wristOf, type Arm, type Wrist } from '../src/player/wrist'

/** An arm that hangs down with the forearm ahead: the elbow is below the shoulder. */
const bentArm = (side: Side): { readonly arm: Arm; readonly wrist: ReturnType<typeof vec3> } => {
  const x = side === 'right' ? 0.18 : -0.18
  return { arm: { side, shoulder: vec3(x, 1.4, 0), pole: vec3(0, -1, 0.2) }, wrist: vec3(x, 1.13, -0.26) }
}
const axes = (side: Side, hand: Quat) => ({
  fingers: rotate(hand, vec3(0, -1, 0)), palm: rotate(hand, vec3(side === 'right' ? -1 : 1, 0, 0)), thumb: rotate(hand, vec3(0, 0, -1)),
})
const apart = (a: Quat, b: Quat): number => {
  const { w } = quatMultiply(quatInverse(a), b)
  return 2 * Math.acos(Math.min(1, Math.abs(w)))
}

describe('a wrist', () => {
  it('that is not bent goes on in the direction of the forearm, with the thumb up and the palm toward the body', () => {
    for (const side of SIDES) {
      const { arm, wrist } = bentArm(side)
      const { fingers, palm, thumb } = axes(side, straightHand(arm, wrist))
      expect(fingers.z).toBeLessThan(-0.95)
      expect(thumb.y).toBeGreaterThan(0.95)
      expect(palm.x * (side === 'right' ? -1 : 1)).toBeGreaterThan(0.99)
    }
  })

  it('turns the palm up, and bends toward the palm and toward the little finger', () => {
    for (const side of SIDES) {
      const { arm, wrist } = bentArm(side)
      const straight = straightHand(arm, wrist)
      expect(axes(side, handFrom(side, straight, { turn: 1.4, flex: 0, aside: 0 })).palm.y).toBeGreaterThan(0.9)
      expect(axes(side, handFrom(side, straight, { turn: 0, flex: 1, aside: 0 })).fingers.x * (side === 'right' ? -1 : 1)).toBeGreaterThan(0.8)
      expect(axes(side, handFrom(side, straight, { turn: 0, flex: 0, aside: 1 })).fingers.y).toBeLessThan(-0.8)
    }
  })

  it('is read the way it was made', () => {
    const wrists: readonly Wrist[] = [{ turn: 0, flex: 0, aside: 0 }, { turn: 0.7, flex: -0.8, aside: 0.3 }, { turn: -1.3, flex: 0.6, aside: -0.2 }, { turn: 2.5, flex: 1.2, aside: 0.9 }]
    for (const side of SIDES) for (const wanted of wrists) {
      const { arm, wrist } = bentArm(side)
      const straight = straightHand(arm, wrist)
      const read = wristOf(side, straight, handFrom(side, straight, wanted))
      for (const name of ['turn', 'flex', 'aside'] as const) expect(read[name], `${side} ${name}`).toBeCloseTo(wanted[name], 6)
    }
  })

  it('goes only as far as a person can bend it, and leaves alone what is comfortable', () => {
    const easy = { turn: 0.4, flex: -0.5, aside: 0.2 }
    expect(comfortable(easy)).toEqual(easy)
    const { turn, flex, aside } = comfortable({ turn: -2.4, flex: 2, aside: -1 })
    expect(turn).toBeGreaterThan(-1.4)
    expect(flex).toBeLessThan(1.4)
    expect(aside).toBeGreaterThan(-0.4)
    // It still points about the same way.
    expect(flex).toBeGreaterThan(0)
    expect(aside).toBeLessThan(0)
  })

  it('has a place for the thumb however far the elbow is bent', () => {
    const arm: Arm = { side: 'right', shoulder: vec3(0, 0, 0), pole: vec3(1, -0.4, 0) }
    let before: Quat | null = null
    // From a hand at the shoulder to an arm that is longer than it should be.
    for (let far = 0.06; far < 0.62; far += 0.01) {
      const straight = straightHand(arm, vec3(0, far * 0.4, -far * 0.92))
      expect(Number.isFinite(straight.w)).toBe(true)
      if (before) expect(apart(before, straight)).toBeLessThan(0.45)
      before = straight
    }
    expect(dot(axes('right', before!).thumb, normalize(vec3(-1, 0.4, 0)))).toBeGreaterThan(0.9)
    expect(apart(before!, quatMultiply(before!, quatFromAxis(vec3(0, 1, 0), 0.5)))).toBeCloseTo(0.5, 5)
  })

  it('is relieved by the elbow, which swings to the side where that helps, without a jump', () => {
    for (const side of SIDES) {
      const { arm, wrist } = bentArm(side)
      const bentBy = (pole: ReturnType<typeof vec3>, hand: Quat): number => {
        const { flex, aside } = wristOf(side, straightHand({ ...arm, pole }, wrist), hand)
        return Math.hypot(flex, aside)
      }
      const straight = straightHand(arm, wrist)
      // Nothing to do for a hand in line with the arm.
      expect(dot(easedPole(arm, { position: wrist, rotation: straight }), square(arm.pole, normalize(sub(wrist, arm.shoulder))))).toBeGreaterThan(0.99)
      let before: ReturnType<typeof vec3> | null = null
      for (let flex = -1.4; flex < 1.4; flex += 0.02) {
        const hand = handFrom(side, straight, { turn: 0, flex, aside: 0.2 })
        const pole = easedPole(arm, { position: wrist, rotation: hand })
        expect(bentBy(pole, hand)).toBeLessThan(bentBy(arm.pole, hand) + 1e-3)
        if (before) expect(dot(normalize(before), normalize(pole))).toBeGreaterThan(Math.cos(0.09))
        before = pole
      }
      const back = handFrom(side, straight, { turn: 0, flex: -1.2, aside: 0 })
      expect(bentBy(easedPole(arm, { position: wrist, rotation: back }), back)).toBeLessThan(1.1)
    }
  })
})
