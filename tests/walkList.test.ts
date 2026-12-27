import { describe, expect, it } from 'vitest'
import { TOUCH_WELCOME, WELCOME, welcomeFor } from '../src/ui/messages'
import { walkDetails } from '../src/ui/walkList'

describe('what the player reads about saved walks', () => {
  it('tells how long somebody walked and when it was saved', () => {
    const savedAt = Date.UTC(2026, 11, 26, 21, 40)
    const details = (seconds: number): string => walkDetails({ seconds, savedAt }, 'UTC')
    expect(details(12)).toBe('Less than a minute, 26 Dec, 21:40')
    expect(details(62)).toBe('1 minute, 26 Dec, 21:40')
    expect(details(35 * 60)).toBe('35 minutes, 26 Dec, 21:40')
    expect(details(125 * 60)).toBe('2 h 5 min, 26 Dec, 21:40')
  })

  it('says how the walk begins, and always which keys there are', () => {
    expect(welcomeFor('new', 'keys')).toBe(WELCOME)
    expect(welcomeFor('new', 'touch')).toBe(TOUCH_WELCOME)
    for (const start of ['resumed', 'changedForest', 'unreadable'] as const) {
      expect(welcomeFor(start, 'touch')).toMatch(/^.+\nLeft thumb/)
      expect(welcomeFor(start, 'touch')).not.toContain('[')
    }
  })
})
