import { el, show } from './dom'
import type { Hints } from './hints'

export interface HudState extends Hints {
  readonly charge: number
  readonly atLimit: boolean
  /** The shovel reaches the ground under the crosshair. */
  readonly canDig: boolean
  readonly active: boolean
}

const NOTICE_SECONDS = 4.5

/** Crosshair, two lines of help, short messages and the throw bar. */
export class Hud {
  readonly root: HTMLElement
  private readonly around = el('p', { 'data-testid': 'prompt' })
  private readonly hand = el('p', { 'data-testid': 'hand-keys' })
  private readonly bar = el('span')
  private readonly power = el('div', { class: 'power', 'data-testid': 'power' }, this.bar)
  private readonly limit = el('p', { class: 'limit', 'data-testid': 'limit' }, 'The brambles get too thick here. Stay near the stream.')
  /** Lives outside the root: it must also show while the backpack is open. */
  readonly notice = el('p', { class: 'notice', role: 'status', 'data-testid': 'notice' })
  private readonly crosshair = el('i', { class: 'crosshair' })
  private noticeTimer = 0
  private last: HudState | null = null

  constructor(...parts: readonly HTMLElement[]) {
    this.root = el('div', { class: 'hud' }, this.crosshair, this.power, this.limit, el('div', { class: 'below' }, this.around, this.hand, ...parts))
  }

  /** Keys in square brackets are drawn as key caps. */
  notify(text: string, seconds = NOTICE_SECONDS): void {
    this.notice.replaceChildren(...this.withKeys(text))
    this.notice.classList.add('on')
    clearTimeout(this.noticeTimer)
    this.noticeTimer = window.setTimeout(() => this.notice.classList.remove('on'), seconds * 1000)
  }

  update(state: HudState): void {
    const { last } = this
    if (last && last.around === state.around && last.hand === state.hand && last.charge === state.charge && last.atLimit === state.atLimit && last.active === state.active && last.canDig === state.canDig) return
    this.last = state
    show(this.root, state.active)
    if (last?.around !== state.around) this.around.replaceChildren(...this.withKeys(state.around))
    if (last?.hand !== state.hand) this.hand.replaceChildren(...this.withKeys(state.hand))
    show(this.power, state.charge > 0)
    this.bar.style.transform = `scaleX(${state.charge})`
    this.crosshair.classList.toggle('dig', state.canDig)
    this.limit.classList.toggle('on', state.atLimit)
  }

  /** "[E] Pick up" shows E as a key cap. */
  private withKeys(text: string): readonly Node[] {
    return text.split(/(\[[^\]]+\])/).filter(Boolean).map((part) =>
      part.startsWith('[') ? el('kbd', {}, part.slice(1, -1)) : document.createTextNode(part))
  }
}
