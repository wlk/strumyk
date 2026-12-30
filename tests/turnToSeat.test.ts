import { describe, expect, it } from 'vitest'
import { turnBetween, vec3 } from '../src/core/math'
import { TurnToSeat } from '../src/game/shell/turnToSeat'
import type { Seat } from '../src/player/sitting'

const seatToward = (yaw: number): Seat => ({ from: vec3(0, 0, 0), boots: vec3(0, 0, 0), top: vec3(0, 0.5, -0.4), yaw, hangs: false, item: null, before: null, onGround: false })
/** Somebody in front of a seat, and how their view goes. `rate`: pictures per second. */
const onlooker = (yaw: number, pitch: number, rate = 60) => {
  const turning = new TurnToSeat()
  const looking = { yaw, pitch, look(dYaw: number, dPitch: number) { this.yaw += dYaw; this.pitch += dPitch } }
  let now = 3
  let fastest = 0
  return {
    looking,
    get fastest() { return fastest },
    wait(seconds: number, seat: Seat | null, own = 0) {
      for (let t = 0; t < seconds; t += 1 / rate) {
        const before = looking.yaw
        turning.update(seat, now, looking)
        fastest = Math.max(fastest, Math.abs(looking.yaw - before) * rate)
        looking.yaw += own / rate
        now += 1 / rate
      }
    },
  }
}

describe('the view of somebody who sits down', () => {
  it('turns away from the seat with the body, up from the ground, and is free again after that', () => {
    const one = onlooker(0, -0.7)
    const seat = seatToward(Math.PI - 0.2)
    one.wait(0.3, seat)
    expect(Math.abs(turnBetween(0, one.looking.yaw))).toBeLessThan(0.6)
    one.wait(1.5, seat)
    expect(turnBetween(one.looking.yaw, seat.yaw)).toBeCloseTo(0, 5)
    expect(one.looking.pitch).toBeGreaterThan(-0.2)
    // Nobody is swung around.
    expect(one.fastest).toBeLessThan(4)
    one.looking.yaw += 1.4
    one.wait(1, seat)
    expect(turnBetween(one.looking.yaw, seat.yaw + 1.4)).toBeCloseTo(0, 5)
  })

  it('stays as it is for whoever has the seat behind them already', () => {
    const one = onlooker(0.3, 0.1)
    one.wait(2, seatToward(-0.4))
    expect(one.looking).toMatchObject({ yaw: 0.3, pitch: 0.1 })
  })

  it('goes where the player turns it meanwhile, too', () => {
    const one = onlooker(0, -0.1)
    const seat = seatToward(3)
    // They would rather look to the other side.
    one.wait(2, seat, -0.25)
    expect(turnBetween(seat.yaw, one.looking.yaw)).toBeCloseTo(-0.5, 1)
  })

  it('does not go too far for somebody who turns round on their own', () => {
    const seat = seatToward(3.1)
    for (const own of [1, 2, 3.1, 6.2]) {
      const one = onlooker(0, -0.1)
      // The whole way or a part of it, at different speeds.
      const seconds = Math.min(1, 3.1 / own)
      one.wait(seconds, seat, own)
      one.wait(2.5 - seconds, seat)
      // Up to one picture more is their own.
      expect(one.looking.yaw, `${own} rad/s`).toBeGreaterThan(3.05)
      expect(one.looking.yaw, `${own} rad/s`).toBeLessThan(3.1 + own / 60 + 0.05)
    }
  })

  it('leaves the view alone when they have turned round and look back again', () => {
    const one = onlooker(0, -0.1)
    const seat = seatToward(3)
    one.wait(0.5, seat, 6)
    one.wait(0.3, seat, -3)
    one.wait(2, seat)
    // Only what they did themselves.
    expect(one.looking.yaw).toBeGreaterThan(1.95)
    expect(one.looking.yaw).toBeLessThan(2.35)
  })

  it('goes on in the same direction when the hand trembles, also halfway round', () => {
    const one = onlooker(0, -0.1)
    const seat = seatToward(Math.PI - 0.005)
    one.wait(0.1, seat, -0.3)
    one.wait(2.4, seat)
    expect(turnBetween(seat.yaw, one.looking.yaw)).toBeCloseTo(-0.03, 1)
    expect(one.looking.yaw).toBeGreaterThan(3)
  })

  it('stops turning when they stand up again', () => {
    const one = onlooker(0, -0.1)
    one.wait(0.5, seatToward(3))
    const { yaw } = one.looking
    one.wait(1, null)
    expect(one.looking.yaw).toBe(yaw)
  })

  it('does not depend on how many pictures there are', () => {
    const [few, many] = [onlooker(0, -0.7, 11), onlooker(0, -0.7, 144)]
    for (const one of [few, many]) one.wait(2, seatToward(2.5))
    expect(few.looking.yaw).toBeCloseTo(many.looking.yaw, 5)
    expect(few.looking.pitch).toBeCloseTo(many.looking.pitch, 5)
  })
})
