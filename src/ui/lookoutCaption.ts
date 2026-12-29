import { el } from './dom'
import { BACK_TO_GAME } from './messages'

/** What somebody reads while the camera hangs over them: how to get back. */
export class LookoutCaption {
  readonly root = el('section', { class: 'lookout', role: 'status', 'data-testid': 'lookout' },
    el('p', { class: 'keys-only' }, BACK_TO_GAME.keys), el('p', { class: 'touch-only' }, BACK_TO_GAME.touch), el('p', { class: 'pad-only' }, BACK_TO_GAME.pad))

  /** May be called for every picture. */
  show(on: boolean): void { this.root.classList.toggle('on', on) }
}
