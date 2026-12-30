import { closePanel, el, isShown, onTap, openPanel } from './dom'
import { listenToKeys } from './panelFocus'
import type { StartChoice, StartId } from './startChoices'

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
    listenToKeys(this.root)
  }

  get isOpen(): boolean { return isShown(this.root) }

  /** Also after something that was begun here has ended without a walk: the choices are back. */
  open(): void {
    openPanel(this.root, this.buttons[0])
  }

  close(): void { closePanel(this.root) }
}
