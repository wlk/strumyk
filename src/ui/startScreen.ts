import type { Direction } from '../player/padControls'
import { el, onTap, show } from './dom'
import { useWithPad } from './panelFocus'
import type { StartChoice, StartId } from './startChoices'

const ARROWS: Readonly<Record<string, Direction>> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

/**
 * The ways to begin, over the forest that has just grown: one click, tap or press chooses and begins. It lies where
 * the words of the loading screen were, so the name of the game stays in its place while the pictures give way to
 * the forest. Nothing here knows what a choice does: `Game` is told its id.
 */
export class StartScreen {
  readonly root: HTMLElement
  private readonly buttons: readonly HTMLButtonElement[]

  constructor(readonly choices: readonly StartChoice[], onChoose: (id: StartId) => void) {
    this.buttons = choices.map(({ id, label, hint }) => {
      const button = el('button', { type: 'button', 'data-testid': `start-${id}` }, el('strong', {}, label), ...(hint === '' ? [] : [el('small', {}, hint)]))
      onTap(button, () => { if (this.isOpen) onChoose(id) })
      return button
    })
    this.root = el('section', { class: 'start', 'aria-label': 'Begin', 'data-testid': 'start', hidden: '' },
      el('h1', {}, 'Strumyk'), el('div', { class: 'start-choices' }, ...this.buttons))
    // Tab works as on every page. The arrows are what a hand on the keys of the game finds first.
    this.root.addEventListener('keydown', (event) => {
      const direction = ARROWS[event.code]
      if (!direction) return
      event.preventDefault()
      useWithPad(this.root, direction)
    })
  }

  get isOpen(): boolean { return !this.root.hidden }

  /** Also after something that was begun here has ended without a walk: the choices are back. */
  open(): void {
    show(this.root, true)
    // Enter and the button of a controller begin with the first one.
    this.buttons[0]?.focus({ preventScroll: true })
  }

  close(): void {
    for (const button of this.buttons) button.blur()
    show(this.root, false)
  }
}
