import { describe, expect, it } from 'vitest'
import { fieldOfView, pixelRatio, Sharpness } from '../src/render/screenFit'
import { presetOf, QUALITY } from '../src/render/quality'
import { QUALITIES } from '../src/config/settings'

const across = (aspect: number): number => (2 * Math.atan(Math.tan((fieldOfView(aspect) * Math.PI) / 360) * aspect) * 180) / Math.PI

describe('field of view', () => {
  it('is the same on every wide screen', () => {
    for (const aspect of [1, 16 / 9, 2.2, 3.5]) expect(fieldOfView(aspect)).toBe(68)
  })

  it('opens up on an upright phone instead of showing a narrow slit', () => {
    expect(across(0.6)).toBeGreaterThan(49)
    expect(across(0.46)).toBeGreaterThan(40)
    expect(fieldOfView(0.3)).toBeLessThanOrEqual(84)
  })
})

describe('resolution', () => {
  const phone = { width: 734, height: 343, density: 3 }

  it('on a computer is what the quality says, never more than the screen has', () => {
    const desk = { width: 1920, height: 1080, density: 1 }
    expect(pixelRatio(QUALITY.low, desk)).toBe(0.8)
    expect(pixelRatio(QUALITY.high, desk)).toBe(1)
    expect(pixelRatio(QUALITY.high, { ...desk, density: 2 })).toBe(1.5)
    // A small window stays cheap.
    expect(pixelRatio(QUALITY.low, { width: 640, height: 400, density: 2 })).toBe(0.8)
  })

  it('on a phone has enough pixels to look sharp, but far fewer than the screen', () => {
    for (const quality of QUALITIES) {
      const ratio = pixelRatio(presetOf(quality, true), phone)
      expect(ratio * phone.height, quality).toBeGreaterThan(480)
      expect(ratio, quality).toBeLessThan(phone.density)
    }
  })

  it('on a large tablet does not grow beyond the quality', () => {
    expect(pixelRatio(presetOf('low', true), { width: 1366, height: 1024, density: 2 })).toBe(QUALITY.low.pixelRatio)
  })
})

describe('sharpness on slow phones', () => {
  /** Frames for a number of seconds; `cost` is how long one takes at a given scale. */
  const play = (sharpness: Sharpness, seconds: number, cost: (scale: number) => number): number => {
    let changes = 0
    for (let t = 0; t < seconds;) {
      const dt = cost(sharpness.scale)
      t += dt
      if (sharpness.tick(dt)) changes++
    }
    return changes
  }

  it('stays as it is while the picture is quick enough, also at the 30 frames of a phone that saves power', () => {
    const sharpness = new Sharpness()
    expect(play(sharpness, 60, () => 1 / 30)).toBe(0)
    expect(sharpness.scale).toBe(1)
  })

  it('goes down until the picture is quick enough', () => {
    const sharpness = new Sharpness()
    const cost = (scale: number): number => 0.008 + 0.05 * scale * scale
    play(sharpness, 60, cost)
    expect(sharpness.scale).toBeLessThan(1)
    expect(cost(sharpness.scale)).toBeLessThan(1 / 28)
  })

  it('never makes the picture unreadable', () => {
    const sharpness = new Sharpness()
    play(sharpness, 120, (scale) => 0.2 * scale)
    expect(sharpness.scale).toBeGreaterThanOrEqual(0.55)
  })

  it('comes back when fewer pixels do not help, and leaves it at that', () => {
    const sharpness = new Sharpness()
    const changes = play(sharpness, 60, () => 0.06)
    expect(sharpness.scale).toBe(1)
    expect(changes).toBe(2)
  })

  it('is not misled by a hiccup, such as coming back from another app', () => {
    const sharpness = new Sharpness()
    let t = 0
    expect(play(sharpness, 90, () => { t++; return t % 200 === 0 ? 0.25 : 1 / 30 })).toBe(0)
  })

  it('is not misled by the slow first pictures', () => {
    const sharpness = new Sharpness()
    let first = true
    expect(play(sharpness, 20, () => { const dt = first ? 0.25 : 1 / 60; first = false; return dt })).toBe(0)
  })
})
