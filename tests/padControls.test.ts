import { describe, expect, it } from 'vitest'
import type { PadButton, PadState } from '../src/player/pad'
import { NO_PAD } from '../src/player/pad'
import { PadControls, type Place } from '../src/player/padControls'
import type { Steering } from '../src/player/touchStick'

const FRAME = 1 / 60
const pad = (patch: Partial<PadState>): PadState => ({ ...NO_PAD, ...patch })
const down = (...buttons: readonly PadButton[]): PadState => pad({ pressed: new Set(buttons) })

/** Somebody with a controller in the hands, and a list of what the game hears of it. */
const player = (place: Place = 'forest') => {
  const heard: string[] = []
  let steering: Steering | null = null
  const looked = { yaw: 0, pitch: 0 }
  let scrolled = 0
  let uses = 0
  const controls = new PadControls({
    onUse: () => { uses++ }, onSteer: (next) => { steering = next }, onLook: (yaw, pitch) => { looked.yaw += yaw; looked.pitch += pitch },
    onJump: () => heard.push('jump'), onCrouch: (on) => heard.push(on ? 'crouch' : 'stand'), onSlot: (step) => heard.push(step > 0 ? 'next' : 'previous'),
    onAction: (action) => heard.push(action), onPanel: (press) => heard.push(`panel ${press}`), onScroll: (pixels) => { scrolled += pixels },
  })
  let where = place
  return {
    controls, looked,
    hold(state: PadState, seconds = FRAME) { for (let t = 0; t < seconds - 1e-6; t += FRAME) controls.poll([state], FRAME, where) },
    unplug() { controls.poll([], FRAME, where) },
    goTo(next: Place) { where = next },
    get heard() { return heard.splice(0) },
    get steering() { return steering },
    get scrolled() { return scrolled },
    get uses() { return uses },
  }
}

describe('walking with a controller', () => {
  it('does not begin with a stick that was pushed to end what somebody watched, until it is let go', () => {
    const one = player('nowhere')
    const pushed = pad({ move: { x: 0, y: -1 }, look: { x: 1, y: 0 } })
    one.hold(pushed)
    expect(one.uses).toBe(1)
    one.goTo('forest')
    one.hold(pushed, 0.5)
    expect(one.steering).toBeNull()
    expect(one.looked).toEqual({ yaw: 0, pitch: 0 })
    // Buttons count meanwhile: they were not held.
    one.hold(pad({ ...pushed, pressed: new Set(['a']) }))
    expect(one.heard).toEqual(['jump'])
    one.hold(NO_PAD)
    one.hold(pushed, 0.1)
    expect(one.steering!.forward).toBe(1)
    expect(one.looked.yaw).not.toBe(0)
  })

  it('gives every button its action, once for each press', () => {
    const expected: readonly (readonly [PadButton, string])[] = [
      ['a', 'jump'], ['rightGrip', 'jump'], ['b', 'crouch'], ['y', 'stow'], ['lt', 'secondary'], ['rightStick', 'sit'], ['up', 'prop'], ['down', 'drop'], ['left', 'previous'], ['right', 'next'], ['view', 'backpack'], ['menu', 'menu'],
    ]
    for (const [button, action] of expected) {
      const one = player()
      one.hold(button === 'lt' ? pad({ triggers: { lt: 1, rt: 0 } }) : down(button), 0.5)
      expect(one.heard, button).toEqual([action])
      one.hold(NO_PAD)
      expect(one.heard, button).toEqual([])
    }
  })

  it('tells when the buttons are let go that can be held', () => {
    const one = player()
    one.hold(down('x'), 0.3)
    one.hold(NO_PAD)
    expect(one.heard).toEqual(['use', 'useEnd'])
    one.hold(pad({ triggers: { lt: 0, rt: 1 } }), 0.3)
    one.hold(NO_PAD)
    expect(one.heard).toEqual(['primaryStart', 'primaryEnd'])
    one.hold(down('rb'), 0.3)
    one.hold(NO_PAD)
    expect(one.heard).toEqual(['kick', 'kickEnd'])
  })

  it('takes a trigger that trembles halfway for one pull', () => {
    const one = player()
    for (let n = 0; n < 20; n++) one.hold(pad({ triggers: { lt: 0, rt: n % 2 ? 0.42 : 0.36 } }))
    expect(one.heard).toEqual(['primaryStart'])
  })

  it('stands up again with the same button', () => {
    const one = player()
    one.hold(down('b'))
    one.hold(NO_PAD)
    one.hold(down('b'))
    expect(one.heard).toEqual(['crouch', 'stand'])
  })

  it('runs while a button is held', () => {
    const one = player()
    const ahead = { x: 0, y: -1 }
    one.hold(pad({ move: ahead, pressed: new Set(['lb']) }))
    expect(one.steering?.run).toBe(true)
    one.hold(pad({ move: ahead }))
    expect(one.steering?.run).toBe(false)
    one.hold(pad({ move: ahead, pressed: new Set(['leftGrip']) }))
    expect(one.steering?.run).toBe(true)
  })

  it('keeps running after a click of the stick, until the stick no longer points ahead', () => {
    const one = player()
    const ahead = pad({ move: { x: 0, y: -1 } })
    one.hold({ ...ahead, pressed: new Set(['stick']) })
    one.hold(ahead, 1)
    expect(one.steering?.run).toBe(true)
    one.hold(NO_PAD)
    one.hold(ahead)
    expect(one.steering).toMatchObject({ forward: 1, run: false })
  })

  it('stops walking when the stick goes back', () => {
    const one = player()
    one.hold(pad({ move: { x: 0, y: -1 } }))
    one.hold(NO_PAD)
    expect(one.steering).toMatchObject({ forward: 0, right: 0 })
  })

  it('leaves the thumb on the screen alone while it lies on the table', () => {
    const one = player()
    one.hold(pad({ move: { x: 0.05, y: -0.05 } }), 1)
    expect(one.steering).toBeNull()
    expect(one.uses).toBe(0)
  })

  it('leaves keyboard and touch alone when its sticks are worn and nobody holds it', () => {
    const one = player()
    const worn = pad({ move: { x: 0.2, y: -0.3 }, look: { x: 0.3, y: 0 } })
    one.hold(worn, 1)
    expect([one.steering, one.looked.yaw, one.uses]).toEqual([null, 0, 0])
    // Somebody takes it into the hands: now small movements count too.
    one.hold({ ...worn, pressed: new Set(['lb']) })
    one.hold(worn, 0.2)
    expect(one.steering?.forward).toBeGreaterThan(0)
    expect(one.looked.yaw).toBeLessThan(0)
    // And puts it down for the keyboard.
    one.controls.release()
    const { yaw } = one.looked
    one.hold(worn, 1)
    expect(one.steering).toMatchObject({ forward: 0, right: 0 })
    expect(one.looked.yaw).toBe(yaw)
  })

  it('looks around by time with a stick and by distance with a pad', () => {
    const one = player()
    one.hold(pad({ look: { x: 1, y: 0 } }), 0.5)
    expect(one.looked.yaw).toBeLessThan(-0.7)
    const other = player()
    other.hold(pad({ swipe: { x: -0.5, y: -0.25 } }))
    expect(other.looked.yaw).toBeGreaterThan(0.4)
    expect(other.looked.pitch).toBeGreaterThan(0.2)
  })
})

describe('a controller that is gone', () => {
  it('throws nothing: its battery is empty, nobody has let go', () => {
    const one = player()
    one.hold(pad({ move: { x: 0, y: -1 }, triggers: { lt: 0, rt: 1 } }), 0.5)
    expect(one.heard).toEqual(['primaryStart'])
    one.unplug()
    expect(one.heard).toEqual(['cancel'])
    expect(one.steering).toMatchObject({ forward: 0, right: 0 })
    one.unplug()
    expect(one.heard).toEqual([])
  })
})

describe('panels with a controller', () => {
  it('are walked through with the D-pad or the stick, again and again while it is held', () => {
    const one = player('panel')
    one.hold(down('down'))
    one.hold(NO_PAD)
    expect(one.heard).toEqual(['panel down'])
    one.hold(pad({ move: { x: 0.9, y: 0.1 } }))
    expect(one.heard).toEqual(['panel right'])
    one.hold(NO_PAD)
    one.hold(down('up'), 1)
    const steps = one.heard
    expect(steps.length).toBeGreaterThan(3)
    expect(steps.length).toBeLessThan(10)
    expect(new Set(steps)).toEqual(new Set(['panel up']))
  })

  it('press with A, go back with B, and close with the button that opened them', () => {
    const one = player('panel')
    for (const button of ['a', 'b', 'menu', 'view', 'x', 'rb'] as const) { one.hold(down(button)); one.hold(NO_PAD) }
    expect(one.heard).toEqual(['panel press', 'panel back', 'menu', 'backpack'])
  })

  it('scroll with the right stick and the right pad', () => {
    const one = player('panel')
    one.hold(pad({ look: { x: 0, y: 1 } }), 0.5)
    expect(one.scrolled).toBeGreaterThan(100)
    const other = player('panel')
    other.hold(pad({ swipe: { x: 0, y: -0.5 } }))
    expect(other.scrolled).toBeLessThan(-50)
    expect(other.looked).toEqual({ yaw: 0, pitch: 0 })
  })

  it('do not take the step of a walker for one of their own', () => {
    const one = player()
    const walking = pad({ move: { x: 0, y: 1 } })
    one.hold(walking, 0.5)
    one.goTo('panel')
    one.hold(walking, 1)
    expect(one.heard).toEqual([])
    one.hold(NO_PAD)
    one.hold(walking)
    expect(one.heard).toEqual(['panel down'])
  })

  it('do not hand a button on to the forest: A on Continue is no jump', () => {
    const one = player('panel')
    one.hold(down('a'))
    one.goTo('forest')
    one.hold(down('a'), 0.3)
    one.hold(NO_PAD)
    expect(one.heard).toEqual(['panel press'])
  })
})
