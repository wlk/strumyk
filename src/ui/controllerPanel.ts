import { el, show } from './dom'
import { STEAM_TEXTS, type SteamNote } from './messages'

/** The part of the settings for controllers. Most need nothing; a Steam Controller has to be allowed once. */
export class ControllerPanel {
  private readonly text = el('p', { role: 'status', 'data-testid': 'controller-status' })
  private readonly connect = el('button', { type: 'button', 'data-testid': 'steam-connect' }, 'Connect a Steam Controller')
  readonly root = el('fieldset', { class: 'controller keys-only pad-only', 'data-testid': 'controller' }, el('legend', {}, 'Controller'), this.text, this.connect)

  constructor(onConnect: () => void) {
    this.connect.addEventListener('click', onConnect)
    this.sync('unsupported')
  }

  sync(state: SteamNote): void {
    this.text.textContent = STEAM_TEXTS[state]
    this.text.classList.toggle('error', state === 'failed' || state === 'refused')
    show(this.connect, state === 'none' || state === 'failed' || state === 'refused')
  }
}
