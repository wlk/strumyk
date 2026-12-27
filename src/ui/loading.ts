import type { Season } from '../config/settings'
import { VERSION } from '../config/version'
import { el, show } from './dom'
import { DEVICES } from './messages'
import { fadeOf, joinsAfter, SEASON_LASTS, yearFrom } from './seasonsTurn'

/** Made by tools/build_seasons.py: the same place in the game, once in each season. */
const BASE = `${import.meta.env.BASE_URL}seasons/`
/** The first picture comes out of the dark, and the walk out of the last one, seconds. */
const APPEAR = 0.6
const LEAVE = 0.9

/** The first one is seen at once. The others must not hold up the game, which comes at the same time. */
const pictureOf = (season: Season, n: number): HTMLImageElement =>
  el('img', { alt: '', 'data-season': season, fetchpriority: n === 0 ? 'high' : 'low' })
/** Phones held upright get pictures of their own: of the wide ones they would see a narrow strip, much enlarged. */
const framed = (picture: HTMLImageElement, season: Season): HTMLPictureElement => {
  const frame = el('picture', {}, el('source', { media: '(orientation: portrait)', srcset: `${BASE}${season}-tall.avif` }), picture)
  // Only now: with an address before it has its frame, Safari loads the wide picture as well.
  picture.src = `${BASE}${season}-wide.avif`
  return frame
}

/** Whether a picture is there and can be drawn without delay. */
const arrival = (picture: HTMLImageElement): Promise<boolean> => picture.decode().then(() => true, () => false)

/**
 * The year begins with the first picture that is there, and each of the others joins when it comes. Until then, or if it
 * never comes, the season before it stays: on a slow connection one late picture must not hold up the rest.
 */
const turn = async (pictures: readonly HTMLImageElement[]): Promise<void> => {
  const count = pictures.length
  const arrivals = pictures.map(arrival)
  await Promise.race(arrivals)
  const begun = performance.now()
  const join = (picture: HTMLImageElement, n: number): void => {
    // It lies under all others and stays: only this once does it come out of the dark.
    if (n === 0) {
      picture.animate({ opacity: [0, 1] }, { duration: APPEAR * 1000, easing: 'ease-out', fill: 'forwards' })
      return
    }
    const year = fadeOf(n, count).map((moment) => ({ ...moment, easing: 'ease-in-out' }))
    const delay = joinsAfter(n, count, (performance.now() - begun) / 1000) * 1000
    picture.animate(year, { duration: SEASON_LASTS * count * 1000, delay, iterations: Infinity })
  }
  arrivals.forEach((arrived, n) => void arrived.then((there) => { if (there) join(pictures[n]!, n) }))
}

/**
 * The seasons pass over the footbridge until the walk begins. Growing the forest keeps the page busy for seconds, and
 * nothing that needs JavaScript moves then. Therefore every picture gets its whole year at once, as an animation of
 * opacity only, which the browser draws without the page.
 */
export class Loading {
  private readonly text = el('p', { role: 'status', 'data-testid': 'status' }, 'Growing the forest…')
  readonly root: HTMLElement

  constructor(season: Season) {
    const seasons = yearFrom(season)
    const pictures = seasons.map(pictureOf)
    const year = el('div', { class: 'year', 'aria-hidden': 'true' }, ...seasons.map((name, n) => framed(pictures[n]!, name)))
    this.root = el('section', { class: 'loading', 'data-testid': 'loading' }, year,
      el('div', { class: 'words' }, el('h1', {}, 'Strumyk'), this.text, el('small', { 'data-testid': 'loading-devices' }, DEVICES), el('small', {}, VERSION)))
    void turn(pictures)
  }

  progress(text: string): void { this.text.textContent = text }

  fail(message: string): void {
    this.root.classList.add('error')
    this.progress(message)
  }

  /** The player can walk at once, while the picture still fades. */
  done(): void {
    this.root.classList.add('leaving')
    const leave = this.root.animate({ opacity: [1, 0] }, { duration: LEAVE * 1000, easing: 'ease-in-out', fill: 'forwards' })
    const gone = (): void => {
      show(this.root, false)
      this.root.querySelector('.year')?.remove() // five pictures as large as the screen are a lot of memory for a phone
    }
    // Not a timer: the first pictures of the walk are slow, and it would run out before anything has faded.
    void leave.finished.then(gone, gone)
  }
}
