import { describe, expect, it } from 'vitest'
import { TOUCH_WELCOME, WELCOME, welcomeFor } from '../src/ui/messages'
import { walkDetails, walkTotals } from '../src/ui/walkList'

describe('what the player reads about saved walks', () => {
  const savedAt = Date.UTC(2026, 11, 26, 21, 40)
  const details = (seconds: number, metres?: number): string => walkDetails({ seconds, metres, savedAt }, 'UTC')

  it('tells how long somebody played and when it was saved', () => {
    expect(details(12)).toBe('Less than a minute played, saved 26 Dec, 21:40')
    expect(details(62)).toBe('1 minute played, saved 26 Dec, 21:40')
    expect(details(35 * 60)).toBe('35 minutes played, saved 26 Dec, 21:40')
    expect(details(125 * 60)).toBe('2 h 5 min played, saved 26 Dec, 21:40')
  })

  it('tells how far they walked, in metres until it is a kilometre', () => {
    const far = (metres: number): string => /played, (.*) walked/.exec(details(60, metres))![1]!
    expect(details(35 * 60, 2438)).toBe('35 minutes played, 2.4 km walked, saved 26 Dec, 21:40')
    expect([0, 4, 87, 994].map(far)).toEqual(['0 m', '0 m', '90 m', '990 m'])
    expect([996, 1000, 1049, 12_345, 123_456].map(far)).toEqual(['1.0 km', '1.0 km', '1.0 km', '12.3 km', '123.5 km'])
  })

  it('adds up all walks as soon as there are several', () => {
    const one = { seconds: 3000, metres: 1900 }
    expect(walkTotals([])).toBe('')
    expect(walkTotals([one])).toBe('')
    expect(walkTotals([one, { seconds: 1800, metres: 700 }])).toBe('All walks together: 1 h 20 min played, 2.6 km walked.')
    // Nobody counted the metres of a walk from an older version.
    expect(walkTotals([one, { seconds: 600 }])).toBe('All walks together: 1 h 0 min played, 1.9 km walked.')
    expect(walkTotals([{ seconds: 600 }, { seconds: 600 }])).toBe('All walks together: 20 minutes played.')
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
