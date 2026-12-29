import { describe, expect, it } from 'vitest'
import { createRandom } from '../src/core/random'
import { CLEAR, Lens, MOST_MARKS, type Mark, type Sky } from '../src/sim/lens'

/** What sticks to the lens through which the player sees the forest. All of it has to be slight. */

const STEP = 1 / 60
const DRY: Sky = { rain: 0, snow: 0, pitch: 0 }
const RAIN: Sky = { ...DRY, rain: 1 }
const SNOW: Sky = { ...DRY, snow: 1 }

const lens = (): Lens => new Lens(createRandom(7))
/** Lets time pass and looks at every picture. */
const wait = (on: Lens, seconds: number, sky = DRY, look: (marks: readonly Mark[]) => void = () => undefined): void => {
  for (let t = 0; t < seconds; t += STEP) { on.step(STEP, sky); look(on.marks) }
}
const meanOf = (seconds: number, sky: Sky): { readonly mean: number; readonly most: number } => {
  let [sum, pictures, most] = [0, 0, 0]
  wait(lens(), seconds, sky, (marks) => { sum += marks.length; pictures++; most = Math.max(most, marks.length) })
  return { mean: sum / pictures, most }
}

describe('the lens', () => {
  it('stays clean in dry weather', () => {
    expect(meanOf(60, DRY)).toEqual({ mean: 0, most: 0 })
  })

  it('catches a drop now and then in rain, and never many at once', () => {
    const { mean, most } = meanOf(180, RAIN)
    expect(mean).toBeGreaterThan(0.7)
    expect(mean).toBeLessThan(4)
    expect(most).toBeLessThan(MOST_MARKS)
    expect(meanOf(180, { ...RAIN, rain: 0.3 }).mean).toBeLessThan(mean * 0.6)
  })

  it('catches more of it when somebody looks up, and hardly any when they look at the ground', () => {
    const [up, level, down] = [0.9, 0, -0.9].map((pitch) => meanOf(180, { ...RAIN, pitch }).mean)
    expect(up!).toBeGreaterThan(level! * 1.4)
    expect(down!).toBeLessThan(level! * 0.4)
  })

  it('stays free in the middle, where somebody aims', () => {
    for (const sky of [RAIN, SNOW]) wait(lens(), 90, sky, (marks) => {
      for (const { x, y } of marks) expect(Math.hypot(x, y)).toBeGreaterThan(CLEAR - 0.001)
    })
    const on = lens()
    for (let n = 0; n < 40; n++) {
      on.catch('mud', { right: 0.01 * n - 0.2, up: 0 })
      on.step(STEP, DRY)
      for (const { x, y } of on.marks) expect(Math.hypot(x, y)).toBeGreaterThan(CLEAR - 0.001)
    }
  })

  it('has small marks only, and none that hides what is behind it', () => {
    for (const kind of ['water', 'mud', 'snow', 'leaf', 'twig'] as const) {
      const on = lens()
      for (let n = 0; n < 30; n++) {
        on.catch(kind)
        wait(on, 0.3, DRY, (marks) => {
          for (const { size, shows } of marks) {
            expect(size).toBeGreaterThan(0.004)
            expect(size).toBeLessThan(0.09)
            expect(shows).toBeGreaterThanOrEqual(0)
            expect(shows).toBeLessThanOrEqual(1)
          }
        })
      }
    }
  })

  it('lets water run down and dry', () => {
    const on = lens()
    on.catch('water', { right: 0.5, up: 0.7 })
    let [before, first, last] = [Infinity, 0, 0]
    wait(on, 8, DRY, ([mark]) => {
      if (!mark) return
      first ||= mark.y
      expect(mark.y).toBeLessThanOrEqual(before)
      last = before = mark.y
    })
    expect(first - last).toBeGreaterThan(0.004)
    expect(on.marks).toEqual([])
  })

  it('melts snow: a flake turns into water, and is gone soon', () => {
    const on = lens()
    on.catch('snow', { right: -0.6, up: 0.5 })
    const melted: number[] = []
    wait(on, 6, DRY, ([mark]) => { if (mark) melted.push(mark.melted) })
    expect(melted[0]).toBeLessThan(0.1)
    expect(Math.max(...melted)).toBe(1)
    expect(melted).toEqual([...melted].sort((a, b) => a - b))
    expect(on.marks).toEqual([])
  })

  it('keeps mud longer than water, and lets a leaf slip off', () => {
    const stays = (['water', 'mud', 'leaf'] as const).map((kind) => {
      const times = Array.from({ length: 12 }, (_, n) => {
        const on = new Lens(createRandom(n + 1))
        on.catch(kind)
        let seconds = 0
        wait(on, 20, DRY, (marks) => { seconds += marks.length * STEP })
        return seconds
      })
      return times.reduce((sum, time) => sum + time, 0) / times.length
    })
    expect(stays[1]!).toBeGreaterThan(stays[0]! * 1.3)
    expect(stays[2]!).toBeLessThan(4)
    for (const seconds of stays) expect(seconds).toBeLessThan(12)
  })

  it('comes and goes softly', () => {
    for (const kind of ['water', 'mud', 'snow', 'leaf', 'twig'] as const) {
      const on = lens()
      on.catch(kind)
      let before = 0
      wait(on, 15, DRY, ([mark]) => {
        const now = mark?.shows ?? 0
        // Things land at once, but none of them is gone at once.
        expect(before - now).toBeLessThan(0.08)
        before = now
      })
    }
  })

  it('never holds more than it can, however much is thrown at it', () => {
    const on = lens()
    for (let n = 0; n < 200; n++) on.catch(n % 2 === 0 ? 'mud' : 'water')
    on.step(STEP, RAIN)
    expect(on.marks.length).toBe(MOST_MARKS)
  })

  it('is wiped when the camera goes somewhere else', () => {
    const on = lens()
    on.catch('mud')
    on.step(STEP, DRY)
    on.wipe()
    expect(on.marks).toEqual([])
  })

  it('catches as many as expected on average, and whole ones only', () => {
    let sum = 0
    for (let n = 1; n <= 400; n++) {
      const on = new Lens(createRandom(n))
      on.some('water', 1.3)
      on.step(STEP, DRY)
      sum += on.marks.length
    }
    expect(sum / 400).toBeGreaterThan(1.2)
    expect(sum / 400).toBeLessThan(1.4)
  })

  it('waits for what is still in the air', () => {
    const on = lens()
    on.catch('water', { right: 0.4, up: 0.2 }, 0.5)
    wait(on, 0.4)
    expect(on.marks).toEqual([])
    wait(on, 0.2)
    expect(on.marks.length).toBe(1)
  })
})
