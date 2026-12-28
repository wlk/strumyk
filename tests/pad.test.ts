import { describe, expect, it } from 'vitest'
import { InHand, lookRate, mergePads, NO_PAD, padSteer, type PadState } from '../src/player/pad'
import { readStandard } from '../src/player/standardPad'
import { NO_STEERING } from '../src/player/touchStick'

const pad = (patch: Partial<PadState>): PadState => ({ ...NO_PAD, ...patch })
/** What browsers report for an Xbox controller: 17 buttons and four axes. */
const xbox = (down: Readonly<Record<number, number>> = {}, axes: readonly number[] = [0, 0, 0, 0]) => ({
  axes, buttons: Array.from({ length: 17 }, (_, n) => ({ pressed: (down[n] ?? 0) > 0.1, value: down[n] ?? 0 })),
})

describe('the left stick of a controller', () => {
  it('does nothing while it rests, also when it is worn and not quite in the middle', () => {
    expect(padSteer({ x: 0, y: 0 }, false)).toEqual(NO_STEERING)
    expect(padSteer({ x: 0.12, y: -0.13 }, false)).toEqual(NO_STEERING)
    expect(padSteer({ x: 0.12, y: -0.13 }, true)).toEqual(NO_STEERING)
  })

  it('walks where it points, slowly when it is pushed only a little', () => {
    expect(padSteer({ x: 0, y: -1 }, false)).toMatchObject({ forward: 1, slow: false, run: false })
    expect(padSteer({ x: 1, y: 0 }, false).right).toBeCloseTo(1)
    expect(padSteer({ x: 0, y: 1 }, false).forward).toBeCloseTo(-1)
    expect(padSteer({ x: 0, y: -0.45 }, false).slow).toBe(true)
  })

  it('runs only when asked to, and only ahead', () => {
    // The sticks of some controllers reach further into the corners.
    expect(padSteer({ x: 0.95, y: -1 }, false).run).toBe(false)
    expect(padSteer({ x: 0, y: -0.5 }, true)).toEqual({ forward: 1, right: 0, slow: false, run: true })
    expect(padSteer({ x: 1, y: 0 }, true).run).toBe(false)
    expect(padSteer({ x: 0, y: 1 }, true).run).toBe(false)
  })
})

describe('the right stick of a controller', () => {
  it('turns the view where it points: left and up are positive', () => {
    for (const rest of [{ x: 0, y: 0 }, { x: 0.1, y: 0.05 }]) {
      const { yaw, pitch } = lookRate(rest)
      expect(Math.abs(yaw) + Math.abs(pitch)).toBe(0)
    }
    expect(lookRate({ x: 1, y: 0 }).yaw).toBeLessThan(-1.5)
    expect(lookRate({ x: 0, y: -1 }).pitch).toBeGreaterThan(1)
  })

  it('is fine near the middle, for aiming', () => {
    expect(lookRate({ x: -0.5, y: 0 }).yaw).toBeLessThan(lookRate({ x: -1, y: 0 }).yaw * 0.35)
  })
})

describe('an Xbox controller', () => {
  it('has its buttons, sticks and triggers in the right places', () => {
    const { move, look, triggers, pressed } = readStandard(xbox({ 0: 1, 5: 1, 7: 0.8, 14: 1 }, [0.5, -0.6, 0.7, 0.8]))
    expect([...pressed].sort()).toEqual(['a', 'left', 'rb'])
    expect(move).toEqual({ x: 0.5, y: -0.6 })
    expect(look).toEqual({ x: 0.7, y: 0.8 })
    expect(triggers).toEqual({ lt: 0, rt: 0.8 })
  })

  it('has sticks that can be pressed', () => {
    expect([...readStandard(xbox({ 10: 1 })).pressed]).toEqual(['stick'])
    expect([...readStandard(xbox({ 11: 1 })).pressed]).toEqual(['rightStick'])
  })

  it('may leave something out', () => {
    expect(readStandard({ axes: [], buttons: [] })).toEqual(NO_PAD)
    expect(readStandard({ axes: [Number.NaN, 5], buttons: [] }).move).toEqual({ x: 0, y: 1 })
  })
})

describe('several controllers', () => {
  it('work like one, so that a controller that appears twice acts only once', () => {
    const one = pad({ pressed: new Set(['a', 'x']), move: { x: 0.1, y: 0 }, triggers: { lt: 0, rt: 0.9 } })
    const other = pad({ pressed: new Set(['a']), move: { x: 0, y: -1 }, look: { x: 0.4, y: 0 }, swipe: { x: 0.2, y: 0 }, triggers: { lt: 0.3, rt: 0.8 } })
    expect(mergePads([one, other])).toEqual({
      pressed: new Set(['a', 'x']), move: { x: 0, y: -1 }, look: { x: 0.4, y: 0 }, swipe: { x: 0.2, y: 0 }, triggers: { lt: 0.3, rt: 0.9 },
    })
    expect(mergePads([])).toEqual(NO_PAD)
  })

  it('are told apart by which one is in the hands', () => {
    const [resting, held] = [NO_PAD, pad({ pressed: new Set(['a']) })]
    const hand = new InHand()
    /** What is in the hands when these have been there for so many seconds. */
    const after = (seconds: number, steam: readonly PadState[], standard: readonly PadState[]) => {
      for (let t = 0; t < seconds; t += 0.05) hand.see(steam, standard, 0.05)
      return hand.kind
    }
    expect(after(0.1, [], [])).toBeNull()
    expect(after(0.1, [], [resting])).toBe('standard')
    // Switched on, but still on the table.
    expect(after(3, [resting], [resting])).toBe('standard')
    for (const state of [held, pad({ move: { x: 0, y: -1 } }), pad({ look: { x: 1, y: 0 } }), pad({ swipe: { x: 0.1, y: 0 } }), pad({ triggers: { lt: 1, rt: 0 } })]) {
      expect(after(0.1, [state], [resting])).toBe('steam')
      expect(after(3, [resting], [resting])).toBe('steam')
      // A worn stick is nobody's hand.
      expect(after(0.1, [resting], [pad({ move: { x: 0.1, y: 0.1 } })])).toBe('steam')
      expect(after(0.1, [resting], [held])).toBe('standard')
    }
    expect(after(0.1, [resting], [])).toBe('steam')
    expect(after(0.1, [], [])).toBeNull()
  })

  it('are not mixed up when Steam shows its own a second time', () => {
    const [resting, held] = [NO_PAD, pad({ pressed: new Set(['a']) })]
    const hand = new InHand()
    hand.see([resting], [resting], 0.05)
    expect(hand.kind).toBe('steam')
    hand.see([held], [held], 0.05)
    expect(hand.kind).toBe('steam')
    // The second one lets go a little later than the real one.
    for (let n = 0; n < 5; n++) hand.see([resting], [held], 0.05)
    expect(hand.kind).toBe('steam')
  })
})
