import { describe, expect, it } from 'vitest'
import { pickNext, type Box } from '../src/ui/panelFocus'

const box = (left: number, top: number, width = 60, height = 20): Box => ({ left, top, right: left + width, bottom: top + height })
/**
 *  0 wide button
 *  1   2   3
 *  4   5
 *  6 wide slider
 */
const PANEL = [box(0, 0, 300), box(0, 40), box(70, 40), box(140, 40), box(0, 70), box(70, 70), box(100, 110, 200)]

describe('the way through a panel', () => {
  it('goes from row to row, to what is nearest there', () => {
    expect(pickNext(PANEL, 1, 'down')).toBe(4)
    expect(pickNext(PANEL, 2, 'down')).toBe(5)
    expect(pickNext(PANEL, 3, 'down')).toBe(5)
    expect(pickNext(PANEL, 5, 'down')).toBe(6)
    expect(pickNext(PANEL, 5, 'up')).toBe(2)
    expect(pickNext(PANEL, 3, 'up')).toBe(0)
  })

  it('goes along a row, and no further than its ends', () => {
    expect(pickNext(PANEL, 1, 'right')).toBe(2)
    expect(pickNext(PANEL, 3, 'left')).toBe(2)
    expect(pickNext(PANEL, 3, 'right')).toBeNull()
    expect(pickNext(PANEL, 1, 'left')).toBeNull()
    expect(pickNext(PANEL, 0, 'up')).toBeNull()
    expect(pickNext(PANEL, 6, 'down')).toBeNull()
  })

  it('stops at the switch in front of a slider, which keeps left and right for itself', () => {
    const slider = (left: number, top: number): Box => ({ ...box(left, top, 180), slides: true })
    // Stream flow, then music with its switch, then look speed.
    const settings = [slider(150, 0), box(0, 30), slider(150, 30), slider(150, 60)]
    expect(pickNext(settings, 0, 'down')).toBe(1)
    expect(pickNext(settings, 1, 'down')).toBe(2)
    expect(pickNext(settings, 1, 'right')).toBe(2)
    expect(pickNext(settings, 2, 'down')).toBe(3)
    expect(pickNext(settings, 3, 'up')).toBe(2)
    expect(pickNext(settings, 2, 'up')).toBe(1)
    expect(pickNext(settings, 1, 'up')).toBe(0)
  })

  it('takes buttons of different height in one line for a row', () => {
    const uneven = [box(0, 0), box(0, 40, 60, 30), box(70, 45, 60, 20), box(0, 90)]
    expect(pickNext(uneven, 1, 'right')).toBe(2)
    expect(pickNext(uneven, 2, 'down')).toBe(3)
    expect(pickNext(uneven, 0, 'down')).toBe(1)
  })
})
