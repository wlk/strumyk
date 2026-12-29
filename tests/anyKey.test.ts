import { describe, expect, it } from 'vitest'
import { onAnyKey } from '../src/game/shell/anyKey'

/** A page on which somebody watches until they press something. */
const watched = () => {
  const page = new EventTarget()
  const meant: boolean[] = []
  let watching = true
  onAnyKey((isMeant) => {
    meant.push(isMeant)
    const was = watching
    if (isMeant) watching = false
    return was
  }, page)
  /** Whether the event went on to the game, and whether the browser does what it usually does then. */
  const send = (type: string, details: object = {}): { readonly game: boolean; readonly browser: boolean } => {
    const event = Object.assign(new Event(type, { cancelable: true, bubbles: true }), details)
    page.dispatchEvent(event)
    return { game: !event.cancelBubble, browser: !event.defaultPrevented }
  }
  return { send, meant, watchAgain: () => { watching = true } }
}
const KEPT = { game: false, browser: false }
const PASSED = { game: true, browser: true }

describe('any key that ends watching', () => {
  it.each(['w', 'Escape', 'Tab', ' ', 'Enter', '/'])('means nothing else: %s', (key) => {
    const { send } = watched()
    // The tab key would take the focus away from the game, and all keys after it.
    expect(send('keydown', { key })).toEqual(KEPT)
    expect(send('keydown', { key })).toEqual(PASSED)
  })

  it('is none of those that belong to the browser or the device', () => {
    const { send, meant } = watched()
    for (const key of ['Shift', 'F11', 'AudioVolumeDown', 'PrintScreen']) expect(send('keydown', { key }), key).toEqual(PASSED)
    expect(send('keydown', { key: 'l', ctrlKey: true })).toEqual(PASSED)
    expect(meant).toEqual([])
  })

  it('is not one that was held down before', () => {
    const { send, meant } = watched()
    expect(send('keydown', { key: 'z', repeat: true })).toEqual(KEPT)
    expect(meant).toEqual([false])
    expect(send('keydown', { key: 'z' })).toEqual(KEPT)
  })
})

describe('a click or tap that ends watching', () => {
  /** As browsers tell about it: only those of the mouse count clicks in `detail`. */
  const FINGER = [['touchend', 0], ['mousedown', 1], ['mouseup', 1], ['click', 1]] as const

  it.each([
    ['of a mouse', [['mousedown', 1], ['pointerup', 0], ['mouseup', 1], ['click', 1]]],
    ['of a finger', [['pointerup', 0], ...FINGER]],
  ] as const)('does not press what lies below it, which cannot be seen: one %s', (_of, rest) => {
    const { send, watchAgain } = watched()
    const press = (pointerId: number, expected: typeof KEPT) => {
      expect(send('pointerdown', { pointerId })).toEqual(expected)
      for (const [type, detail] of rest) if (type === 'pointerup') send(type, { pointerId }); else expect(send(type, { detail }), type).toEqual(expected)
    }
    press(1, KEPT)
    // The next one counts again, and so on.
    press(1, PASSED)
    watchAgain()
    press(2, KEPT)
  })

  it('stays the one that means nothing else when a second finger comes down before it is lifted', () => {
    const { send } = watched()
    const [first, second] = [{ pointerId: 7 }, { pointerId: 8 }]
    expect(send('pointerdown', first)).toEqual(KEPT)
    expect(send('pointerdown', second)).toEqual(PASSED)
    send('pointerup', second)
    for (const [type, detail] of FINGER) expect(send(type, { detail }), type).toEqual(PASSED)
    send('pointerup', first)
    for (const [type, detail] of FINGER) expect(send(type, { detail }), type).toEqual(KEPT)
  })

  it('takes nothing from a button that is pressed with a key or a controller afterwards', () => {
    const { send } = watched()
    expect(send('pointerdown', { pointerId: 1 })).toEqual(KEPT)
    send('pointerup', { pointerId: 1 })
    expect(send('click', { detail: 0 })).toEqual(PASSED)
  })
})
