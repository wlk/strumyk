/**
 * Keys that do not count as any key: those that are held together with others, and those of the browser and the device.
 * Whoever watches the forest for minutes may want the full screen first, a picture of it, or the sound less loud.
 */
const NOT_ANY_KEY = /^(Shift|Control|Alt|AltGraph|Meta|Fn|OS|CapsLock|NumLock|ScrollLock|PrintScreen|Unidentified|F\d+|Audio\w+|Media\w+|Brightness\w+)$/

/** What follows when a mouse or a finger presses. The buttons listen to the last two, and they are there although nobody can see them. */
const SAME_PRESS = ['mousedown', 'mouseup', 'touchend', 'click'] as const

/** A click that counts as none comes from a key or a controller, and belongs to no press. A finger that is lifted is never counted. */
const isByKey = (event: Event): boolean => event.type === 'click' && (event as UIEvent).detail === 0

/** Neither the game nor the browser gets it: the tab key would take the focus away from the game, and all keys after it. */
const keep = (event: Event): void => {
  event.stopPropagation()
  event.preventDefault()
}

/**
 * Somebody watches, and any key, click or tap ends that and means nothing else: no step, no menu. `takes` hears of all of them before anybody
 * else does, and says whether it was meant for it. `meant` is false for a key that is held down: it may have begun what is watched.
 */
export const onAnyKey = (takes: (meant: boolean) => boolean, page: EventTarget = window): void => {
  const before = (type: string, act: (event: Event) => void): void => page.addEventListener(type, act, { capture: true })
  /** Mouse buttons and fingers that are down and mean nothing else. */
  const pressing = new Set<number>()
  /** Whether that is true of the one that was heard of last: browsers tell about each finger in one go. */
  let taken = false
  before('keydown', (event) => {
    const { ctrlKey, metaKey, altKey, key, repeat } = event as KeyboardEvent
    if (ctrlKey || metaKey || altKey || NOT_ANY_KEY.test(key)) return
    if (takes(!repeat)) keep(event)
  })
  before('pointerdown', (event) => {
    const { pointerId } = event as PointerEvent
    taken = takes(true)
    if (!taken) return void pressing.delete(pointerId)
    pressing.add(pointerId)
    keep(event)
  })
  before('pointerup', (event) => { taken = pressing.delete((event as PointerEvent).pointerId) })
  for (const type of SAME_PRESS) before(type, (event) => { if (taken && !isByKey(event)) keep(event) })
}
