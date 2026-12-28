import { describe, expect, it } from 'vitest'
import { hearingOf } from '../src/audio/hearing'

describe('the ears of somebody', () => {
  it('who walks or stands hear everything as loud as it is', () => {
    expect(hearingOf(0)).toEqual({ near: 1, crowns: 1, reach: 1, music: 1 })
  })

  it('who sits still open up: the stream and the birds from further away, more of the wind, and less of the music', () => {
    const { near, crowns, reach, music } = hearingOf(1)
    expect(near).toBeLessThan(0.6)
    expect(crowns).toBeGreaterThan(1.3)
    expect(reach).toBeGreaterThan(1.6)
    // It steps back and does not go away, and nothing gets loud.
    expect(music).toBeGreaterThan(0.45)
    expect(music).toBeLessThan(0.8)
    expect(crowns).toBeLessThan(2)
  })

  it('do so little by little', () => {
    const all = Array.from({ length: 11 }, (_, n) => hearingOf(n / 10))
    for (const [n, now] of all.slice(1).entries()) {
      const before = all[n]!
      expect([now.near < before.near, now.crowns > before.crowns, now.reach > before.reach, now.music < before.music]).toEqual([true, true, true, true])
    }
  })
})
