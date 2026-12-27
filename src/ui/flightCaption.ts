import { el, show } from './dom'
import { FLIGHT_ENDS } from './messages'

/** What the player reads during the flight over the forest: the name of the place below, and how to end the flight. */
export class FlightCaption {
  private readonly place = el('p', { class: 'place', role: 'status', 'data-testid': 'flight-place' })
  readonly root = el('section', { class: 'flight', 'aria-label': 'Flight over the forest', 'data-testid': 'flight', hidden: '' },
    this.place,
    el('small', { class: 'keys-only' }, FLIGHT_ENDS.keys), el('small', { class: 'touch-only' }, FLIGHT_ENDS.touch), el('small', { class: 'pad-only' }, FLIGHT_ENDS.pad))
  private shown: string | null = null

  open(): void {
    this.name(null)
    show(this.root, true)
  }

  close(): void { show(this.root, false) }

  /** The place that the camera has turned to, or null between two. May be called for every picture. */
  name(place: string | null): void {
    if (place === this.shown) return
    this.shown = place
    // Between two places the last name stays while it fades.
    if (place !== null) this.place.textContent = place
    this.place.classList.toggle('on', place !== null)
  }
}
