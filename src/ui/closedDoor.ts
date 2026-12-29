import { closePanel, el, isShown, onTap, openPanel } from './dom'
import { listenToKeys } from './panelFocus'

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
    listenToKeys(this.root)
  }

  get isOpen(): boolean { return isShown(this.root) }

  open(reason: string): void {
    this.reason.textContent = reason
    openPanel(this.root, this.again)
  }

  close(): void { closePanel(this.root) }
}
