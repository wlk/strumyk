import { VERSION } from '../config/version'
import { el, show } from './dom'
import { DEVICES } from './messages'

/** One line in the middle of the picture until the walk begins. */
export class Loading {
  private readonly text = el('p', { role: 'status', 'data-testid': 'status' }, 'Growing the forest…')
  readonly root = el('section', { class: 'loading' }, el('h1', {}, 'Strumyk'), this.text,
    el('small', { 'data-testid': 'loading-devices' }, DEVICES), el('small', {}, VERSION))

  progress(text: string): void { this.text.textContent = text }

  fail(message: string): void {
    this.root.classList.add('error')
    this.progress(message)
  }

  done(): void { show(this.root, false) }
}
