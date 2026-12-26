import { describe, expect, it } from 'vitest'
import { NO_STEERING, steer } from '../src/player/touchStick'

const RADIUS = 60
/** How fast the player ends up, as a share of the walking speed: slow walking halves it. */
const pace = (dy: number): number => {
  const { forward, slow } = steer(0, dy, RADIUS)
  return forward * (slow ? 0.5 : 1)
}

describe('the stick on the screen', () => {
  it('does nothing while the thumb only rests', () => {
    expect(steer(0, 0, RADIUS)).toEqual(NO_STEERING)
    expect(steer(4, -5, RADIUS)).toEqual(NO_STEERING)
  })

  it('walks where the thumb points: up is ahead, right is right', () => {
    expect(steer(0, -RADIUS, RADIUS)).toMatchObject({ forward: 1, right: 0 })
    expect(steer(0, RADIUS, RADIUS)).toMatchObject({ forward: -1, right: 0 })
    expect(steer(RADIUS, 0, RADIUS).right).toBeCloseTo(1)
    const diagonal = steer(-RADIUS, -RADIUS, RADIUS)
    expect(diagonal.forward).toBeCloseTo(-diagonal.right)
    expect(Math.hypot(diagonal.forward, diagonal.right)).toBeCloseTo(1)
  })

  it('gets faster without a jump the further the thumb moves', () => {
    const paces = Array.from({ length: 50 }, (_, n) => pace(-n * RADIUS / 49))
    paces.slice(1).forEach((now, n) => {
      expect(now).toBeGreaterThanOrEqual(paces[n]!)
      expect(now - paces[n]!, `step ${n}`).toBeLessThan(0.05)
    })
    expect(paces.at(-1)).toBeCloseTo(1)
  })

  it('walks quietly with a small movement', () => {
    expect(steer(0, -RADIUS * 0.4, RADIUS).slow).toBe(true)
    expect(steer(0, -RADIUS * 0.9, RADIUS).slow).toBe(false)
  })

  it('runs when pulled far ahead, but not sideways or backwards', () => {
    expect(steer(0, -RADIUS, RADIUS).run).toBe(false)
    expect(steer(0, -RADIUS * 1.5, RADIUS).run).toBe(true)
    expect(steer(RADIUS * 0.5, -RADIUS * 1.5, RADIUS).run).toBe(true)
    expect(steer(RADIUS * 2, 0, RADIUS).run).toBe(false)
    expect(steer(0, RADIUS * 2, RADIUS).run).toBe(false)
  })
})
