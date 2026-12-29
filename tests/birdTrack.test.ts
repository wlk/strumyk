import { describe, expect, it } from 'vitest'
import { vec3 } from '../src/core/math'
import { Track, trackPoint } from '../src/sim/birds/track'

const CIRCLE = Array.from({ length: 12 }, (_, n) => {
  // Seen from above against the clock: to the left all the time, for somebody who looks along the way.
  const angle = (-n / 12) * 2 * Math.PI
  return vec3(20 * Math.cos(angle), 8, 20 * Math.sin(angle))
})
const WINDING = [vec3(0, 10, 0), vec3(20, 12, 5), vec3(40, 11, -4), vec3(60, 15, 0), vec3(80, 14, 9), vec3(100, 12, 0)]

describe('the way of a bird', () => {
  it('passes close by the places that it was planned with, from the first to the last', () => {
    const track = new Track(WINDING)
    const from = { ...track.at(0, trackPoint()) }
    const to = { ...track.at(track.length, trackPoint()) }
    expect(Math.hypot(from.x, from.y - 10, from.z)).toBeLessThan(1)
    expect(Math.hypot(to.x - 100, to.y - 12, to.z)).toBeLessThan(1)
  })

  it('is measured in metres, everywhere', () => {
    const track = new Track(WINDING)
    const [a, b] = [trackPoint(), trackPoint()]
    for (let metres = 0; metres < track.length - 1; metres += 1.7) {
      track.at(metres, a)
      track.at(metres + 0.5, b)
      expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeCloseTo(0.5, 1)
    }
  })

  it('has no corner, and its bend does not jump', () => {
    const track = new Track(WINDING)
    const [a, b] = [trackPoint(), trackPoint()]
    for (let metres = 0; metres < track.length; metres += 0.1) {
      track.at(metres, a)
      track.at(metres + 0.1, b)
      expect(a.dx * b.dx + a.dy * b.dy + a.dz * b.dz).toBeGreaterThan(0.999)
      expect(Math.abs(b.bend - a.bend)).toBeLessThan(0.01)
    }
  })

  it('says how much it turns: to the left is more than zero', () => {
    const track = new Track(CIRCLE, true)
    for (let metres = 0; metres < track.length; metres += 5) {
      const { bend } = track.at(metres, trackPoint())
      expect(bend).toBeGreaterThan(0.04)
      expect(bend).toBeLessThan(0.065)
    }
  })

  it('goes round without a seam', () => {
    const track = new Track(CIRCLE, true)
    const [end, begin] = [{ ...track.at(track.length - 0.01, trackPoint()) }, { ...track.at(0.01, trackPoint()) }]
    expect(Math.hypot(end.x - begin.x, end.y - begin.y, end.z - begin.z)).toBeLessThan(0.05)
    const later = track.at(track.length * 3 + 7, trackPoint())
    const once = { ...track.at(7, trackPoint()) }
    expect(later.x).toBeCloseTo(once.x, 3)
    expect(later.z).toBeCloseTo(once.z, 3)
  })
})
