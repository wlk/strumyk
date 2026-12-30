import { describe, expect, it } from 'vitest'
import { Loop } from '../src/game/shell/loop'
import { STEP } from '../src/physics/physicsWorld'

const MS = STEP * 1000

const play = (handheld = false) => {
  const seen = { polls: 0, steps: 0, pictures: [] as { readonly alpha: number; readonly elapsed: number }[], ready: true }
  const loop = new Loop(handheld, { poll: () => { seen.polls++ }, isReady: () => seen.ready, step: () => { seen.steps++ }, draw: (alpha, elapsed) => { seen.pictures.push({ alpha, elapsed }) } })
  loop.begin(0)
  return { loop, seen }
}

describe('the game loop', () => {
  it('takes as many steps as time has passed, whatever the screen does', () => {
    for (const rate of [30, 60, 75, 144]) {
      const { loop, seen } = play()
      for (let n = 1; n <= rate * 2; n++) loop.frame((n * 1000) / rate)
      expect(seen.pictures.length).toBe(rate * 2)
      expect(Math.abs(seen.steps - 2 / STEP)).toBeLessThanOrEqual(1)
      expect(loop.framesPerSecond).toBeCloseTo(rate, 5)
    }
  })

  it('tells the picture how far the next step has come', () => {
    const { loop, seen } = play()
    loop.frame(MS * 1.25)
    loop.frame(MS * 1.75)
    expect(seen.steps).toBe(1)
    expect(seen.pictures.map(({ alpha }) => Number(alpha.toFixed(6)))).toEqual([0.25, 0.75])
  })

  it('slows down after a hiccup instead of catching up, on phones even sooner', () => {
    const [computer, phone] = [play(), play(true)]
    for (const { loop } of [computer, phone]) loop.frame(3000)
    expect(computer.seen.steps).toBe(4)
    expect(phone.seen.steps).toBe(2)
    // What moves by itself in the picture does not jump either.
    expect(computer.seen.pictures[0]!.elapsed).toBe(0.25)
  })

  it('never lets the time go back: browsers may say of the first picture that it began before the loop', () => {
    const { loop, seen } = play()
    loop.begin(20)
    for (const now of [12, 29]) loop.frame(now)
    expect(seen.pictures.map(({ elapsed }) => elapsed)).toEqual([0, 0.017])
    for (const { alpha } of seen.pictures) expect(alpha).toBeGreaterThanOrEqual(0)
  })

  it('leaves out every other picture of a fast phone, and none of a fast computer', () => {
    const [computer, phone] = [play(), play(true)]
    for (const { loop } of [computer, phone]) for (let n = 1; n <= 120; n++) loop.frame((n * 1000) / 120)
    expect(computer.seen.pictures.length).toBe(120)
    expect(phone.seen.pictures.length).toBe(60)
    expect(Math.abs(phone.seen.steps - 1 / STEP)).toBeLessThanOrEqual(1)
  })

  it('does not count the time without a picture, but looks at the controllers', () => {
    const { loop, seen } = play()
    seen.ready = false
    for (let n = 1; n <= 60; n++) loop.frame(n * MS)
    expect(seen.steps + seen.pictures.length).toBe(0)
    expect(seen.polls).toBe(60)
    seen.ready = true
    loop.frame(61 * MS)
    expect(seen.pictures.length).toBe(1)
    expect(seen.steps).toBeLessThanOrEqual(1)
  })
})
