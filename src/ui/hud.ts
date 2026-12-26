import { el, show } from './dom'

export interface HudState {
  readonly prompt: string
  readonly charge: number
  readonly atLimit: boolean
  /** The shovel reaches the ground under the crosshair. */
  readonly canDig: boolean
  readonly active: boolean
}

const NOTICE_SECONDS = 4.5

/** Crosshair, one line of help, short messages and the throw bar. */
export class Hud {
  readonly root: HTMLElement
  private readonly prompt = el('p', { class: 'prompt', 'data-testid': 'prompt' })
  private readonly bar = el('span')
  private readonly power = el('div', { class: 'power', 'data-testid': 'power' }, this.bar)
  private readonly limit = el('p', { class: 'limit', 'data-testid': 'limit' }, 'The brambles get too thick here. Stay near the stream.')
  /** Lives outside the root: it must also show while the backpack is open. */
  readonly notice = el('p', { class: 'notice', role: 'status', 'data-testid': 'notice' })
  private readonly crosshair = el('i', { class: 'crosshair' })
  private noticeTimer = 0
  private last: HudState | null = null

  constructor(...parts: readonly HTMLElement[]) {
    this.root = el('div', { class: 'hud' }, this.crosshair, this.power, this.prompt, this.limit, ...parts)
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
    if (last && last.prompt === state.prompt && last.charge === state.charge && last.atLimit === state.atLimit && last.active === state.active && last.canDig === state.canDig) return
    this.last = state
    show(this.root, state.active)
    if (last?.prompt !== state.prompt) this.prompt.replaceChildren(...this.withKeys(state.prompt))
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
