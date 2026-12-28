import { el, onTap, show } from './dom'
import { useWithKeys } from './panelFocus'

export interface DoorCallbacks {
  /** Knock once more at the same room. */
  readonly onAgain: () => void
  readonly onAlone: () => void
}

/**
 * An invitation that did not lead into its room. Whoever comes to meet others must not find out later, from an empty
 * forest, that they walk alone: so this stays in front of the forest until it is answered, unlike a short message.
 */
export class ClosedDoor {
  readonly root: HTMLElement
  private readonly reason = el('p', { id: 'door-reason' })
  private readonly again = el('button', { type: 'button', 'data-testid': 'door-again' }, 'Try again')
  private readonly alone = el('button', { type: 'button', 'data-testid': 'door-alone' }, 'Walk alone')

  constructor({ onAgain, onAlone }: DoorCallbacks) {
    this.root = el('section', { class: 'door', role: 'alertdialog', 'aria-label': 'Walk together', 'aria-describedby': 'door-reason', 'data-testid': 'closed-door', hidden: '' },
      el('div', { class: 'door-box' }, this.reason, el('div', { class: 'door-answers' }, this.again, this.alone)))
    onTap(this.again, () => { if (this.isOpen) onAgain() })
    onTap(this.alone, () => { if (this.isOpen) onAlone() })
    // On the window: a click beside the box takes the focus from the buttons, and the keys must still find them.
    addEventListener('keydown', (event) => { if (this.isOpen) useWithKeys(this.root, event) })
  }

  get isOpen(): boolean { return !this.root.hidden }

  open(reason: string): void {
    this.reason.textContent = reason
    show(this.root, true)
    this.again.focus({ preventScroll: true })
  }

  close(): void {
    this.again.blur()
    this.alone.blur()
    show(this.root, false)
  }
}
