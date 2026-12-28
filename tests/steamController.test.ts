import { describe, expect, it } from 'vitest'
import type { PadState } from '../src/player/pad'
import { SteamReports } from '../src/player/steamController'
import { BATTERY, CONNECTED, DISCONNECTED, steamState, type Fingers } from './steamReports'

const FRAME = 1 / 60
const after = (...reports: readonly Fingers[]): PadState => {
  const reader = new SteamReports()
  for (const fingers of reports) expect(reader.read(steamState(fingers))).toBe('state')
  return reader.take(FRAME)
}
const pressedBy = (fingers: Fingers): readonly string[] => [...after(fingers).pressed].sort()

describe('what a Steam Controller sends', () => {
  it('tells when the controller is switched on and off', () => {
    const reader = new SteamReports()
    expect(reader.read(CONNECTED)).toBe('connected')
    expect(reader.read(DISCONNECTED)).toBe('disconnected')
    expect(reader.read(BATTERY)).toBeNull()
  })

  it('is left alone when it makes no sense', () => {
    const reader = new SteamReports()
    expect(reader.read(new DataView(new ArrayBuffer(0)))).toBeNull()
    expect(reader.read(new DataView(new ArrayBuffer(12)))).toBeNull()
    expect(reader.read(new DataView(new Uint8Array(64).fill(255).buffer))).toBeNull()
  })

  it('has every button', () => {
    expect(pressedBy({ down: ['a', 'b', 'x', 'y'] })).toEqual(['a', 'b', 'x', 'y'])
    expect(pressedBy({ down: ['lb', 'rb', 'view', 'menu', 'leftGrip', 'rightGrip'] })).toEqual(['lb', 'leftGrip', 'menu', 'rb', 'rightGrip', 'view'])
    expect(pressedBy({ down: ['stickClick'] })).toEqual(['stick'])
    // It has no right stick: the right pad looks around, and gives way under the thumb.
    expect(pressedBy({ down: ['rightPadTouch', 'rightPadClick'] })).toEqual(['rightStick'])
    // This one switches the controller off when it is held.
    expect(pressedBy({ down: ['steam'] })).toEqual([])
  })

  it('has triggers that can be pulled halfway', () => {
    expect(after({}).triggers).toEqual({ lt: 0, rt: 0 })
    const { triggers } = after({ leftTrigger: 100, rightTrigger: 201 })
    expect(triggers.lt).toBeCloseTo(0.5, 1)
    expect(triggers.rt).toBe(1)
    // The click at the end counts even if the trigger is worn and does not get that far.
    expect(after({ rightTrigger: 40, down: ['rightTriggerDown'] }).triggers.rt).toBe(1)
  })

  it('reports the stick with up as positive, the game wants down', () => {
    const { move } = after({ left: [16384, 32767] })
    expect(move.x).toBeCloseTo(0.5, 2)
    expect(move.y).toBeCloseTo(-1, 2)
  })

  it('uses the same bytes for the stick and the left pad', () => {
    expect(after({ left: [0, 32767] }, { left: [30000, 0], down: ['leftPadTouch'] }).move).toEqual({ x: 0, y: 0 })
    // Both at once: the reports take turns.
    const both = after({ left: [0, 32767] }, { left: [30000, 0], down: ['leftPadTouch', 'stickAndPad'] })
    expect(both.move.y).toBeCloseTo(-1, 2)
  })

  it('makes a D-pad of the left pad when it is clicked, not when it is only touched', () => {
    const click = (x: number, y: number): readonly string[] => pressedBy({ left: [x, y], down: ['leftPadTouch', 'leftPadClick'] })
    expect(click(0, 25000)).toEqual(['up'])
    expect(click(0, -25000)).toEqual(['down'])
    expect(click(-25000, 0)).toEqual(['left'])
    expect(click(25000, 0)).toEqual(['right'])
    expect(click(1000, -2000)).toEqual([])
    expect(pressedBy({ left: [0, 25000], down: ['leftPadTouch'] })).toEqual([])
  })

  it('has older controllers that report the click of the stick as one of the pad', () => {
    expect(pressedBy({ left: [0, 25000], down: ['leftPadClick'] })).toEqual(['stick'])
  })

  it('looks around with the right pad: a finger that moves up looks up', () => {
    const reader = new SteamReports()
    let [x, y] = [0, 0]
    for (let n = 0; n <= 10; n++) {
      reader.read(steamState({ right: [0, n * 2000], down: ['rightPadTouch'] }))
      const { swipe } = reader.take(FRAME)
      ;[x, y] = [x + swipe.x, y + swipe.y]
    }
    expect(y).toBeLessThan(-0.5)
    // The pads are built in at an angle of 15 degrees, for the way a thumb moves.
    expect(Math.abs(x)).toBeCloseTo(Math.abs(y) * Math.tan(15 * Math.PI / 180), 1)
  })

  it('holds nothing any more once it is switched off', () => {
    const reader = new SteamReports()
    reader.read(steamState({ down: ['a'], left: [0, 32767], rightTrigger: 200 }))
    reader.read(DISCONNECTED)
    const { pressed, move, triggers } = reader.take(FRAME)
    expect([pressed.size, move, triggers]).toEqual([0, { x: 0, y: 0 }, { lt: 0, rt: 0 }])
  })
})
