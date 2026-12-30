import { FlightCaption } from '../../ui/flightCaption'
import { Veil } from '../../ui/veil'
import { FlightShow, type FlightStage } from '../flyover/show'
import { onAnyKey } from './anyKey'

/** So many pictures after a jump of the camera the graphics card has everything that is seen there. */
const PICTURES = 3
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
    onAnyKey((meant) => this.takes(meant))
  }

  /**
   * Whatever the player does ends the flight and means nothing else. That also holds for the dark moments before and after, when nothing can
   * be seen. True if the flight took it.
   */
  private takes(meant: boolean): boolean {
    if (this.on && meant) void this.land()
    return this.on
  }
}
