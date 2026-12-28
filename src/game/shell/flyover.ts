import { FlightCaption } from '../../ui/flightCaption'
import { Veil } from '../../ui/veil'
import { FlightShow, type FlightStage } from '../flyover/show'

/** So many pictures after a jump of the camera the graphics card has everything that is seen there. */
const PICTURES = 3
/**
 * Keys that do not end the flight: those that are held together with others, and those of the browser and the device.
 * Whoever watches three minutes of forest may want the full screen first, a picture of it, or the sound less loud.
 */
const NOT_FOR_THE_FLIGHT = /^(Shift|Control|Alt|AltGraph|Meta|Fn|OS|CapsLock|NumLock|ScrollLock|PrintScreen|Unidentified|F\d+|Audio\w+|Media\w+|Brightness\w+)$/

/**
 * After a jump of the camera the next pictures take long: the forest there is made, and the graphics card gets it.
 * Done when they are drawn, and not before the forest there has lived for so many seconds.
 */
const settle = async (seconds: number): Promise<void> => {
  const until = performance.now() + seconds * 1000
  for (let i = 0; i < PICTURES || performance.now() < until; i++) await new Promise(requestAnimationFrame)
}

/** The flight over the forest that can be watched before the walk, with what is seen of it on the page and what ends it. */
export class Flyover extends FlightShow {
  /** From the back to the front. */
  readonly roots: readonly HTMLElement[]

  constructor(hooks: Pick<FlightStage, 'onOver' | 'onFailed'>) {
    const [caption, veil] = [new FlightCaption(), new Veil()]
    super({ ...hooks, curtain: veil, caption, settle })
    this.roots = [caption.root, veil.root]
    // Whatever the player does ends the flight. Keys that are held down do not: one of them may have begun it.
    addEventListener('keydown', (event) => {
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !NOT_FOR_THE_FLIGHT.test(event.key)) this.takes(event, !event.repeat)
    }, { capture: true })
    addEventListener('pointerdown', (event) => {
      // A finger must not also become a click on what lies below when the flight is over.
      if (this.takes(event, true)) event.preventDefault()
    }, { capture: true })
  }

  /**
   * A key or a finger during the flight ends it and means nothing else: no step, no menu. That also holds for the dark
   * moments before and after, when nothing can be seen. True if the flight took it.
   */
  private takes(event: Event, meant: boolean): boolean {
    if (!this.on) return false
    event.stopPropagation()
    if (meant) void this.land()
    return true
  }
}
