import { CHEATS, completed, MARK, readCheat, TypedLines, unknownCheat, written, type Cheat } from './commandLine'
import type { Device } from './device'
import { el, onTap, show } from './dom'

export interface TerminalCallbacks {
  readonly onRun: (cheat: Cheat) => void
  readonly onClose: () => void
}

/**
 * A line to type commands into, and all of them to press: nobody types with a controller, and on a phone the keyboard would cover the forest.
 * It lies at the edge of the picture, and the crosshair stays: some commands do something where the player looks.
 */
export class Terminal {
  private readonly line = el('input', {
    type: 'text', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Command', 'data-testid': 'terminal-line',
  })
  private readonly answer = el('p', { class: 'answer', role: 'status', 'data-testid': 'terminal-answer' })
  private readonly buttons: readonly HTMLButtonElement[]
  readonly root: HTMLElement
  private readonly typed = new TypedLines()

  constructor(private readonly callbacks: TerminalCallbacks) {
    this.buttons = (Object.keys(CHEATS) as readonly Cheat[]).map((cheat) => this.button(cheat))
    const close = el('button', { type: 'button', 'data-testid': 'terminal-close' }, 'Close')
    onTap(close, () => callbacks.onClose())
    const form = el('form', { class: 'keys-only' }, el('span', { 'aria-hidden': 'true' }, '>'), this.line)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      this.enter()
    })
    this.line.addEventListener('keydown', (event) => this.edit(event))
    this.root = el('section', { class: 'terminal', 'aria-label': 'Cheats', 'data-testid': 'terminal', hidden: '' }, el('i', { class: 'crosshair' }),
      el('div', { class: 'box' }, el('header', {}, el('h2', {}, 'Cheats'), close), el('div', { class: 'cheats' }, ...this.buttons), this.answer, form))
  }

  get isOpen(): boolean { return !this.root.hidden }

  /** With keys the first letter of a command is there already: it was the key that opened the terminal. */
  open(device: Device): void {
    this.say('')
    this.line.value = MARK
    show(this.root, true)
    if (device === 'keys') this.line.focus({ preventScroll: true })
    else if (device === 'pad') this.buttons[0]?.focus({ preventScroll: true })
  }

  close(): void {
    show(this.root, false)
    if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
  }

  say(text: string): void {
    this.answer.textContent = text
    show(this.answer, text !== '')
  }

  private button(cheat: Cheat): HTMLButtonElement {
    // Whoever cannot type sees all that there is to press.
    const button = el('button', { type: 'button', class: cheat === 'help' ? 'keys-only' : '', 'data-testid': `cheat-${cheat}` }, el('code', {}, written(cheat)), el('small', {}, CHEATS[cheat]))
    onTap(button, () => this.callbacks.onRun(cheat))
    return button
  }

  private enter(): void {
    const { value } = this.line
    // Enter without a command is a way out.
    if (value.trim() === '' || value.trim() === MARK) return this.callbacks.onClose()
    this.typed.add(value)
    const cheat = readCheat(value)
    this.line.value = MARK
    if (cheat) this.callbacks.onRun(cheat)
    else this.say(unknownCheat(value))
  }

  private edit(event: KeyboardEvent): void {
    const { value } = this.line
    const next = event.code === 'ArrowUp' ? this.typed.earlier(value) : event.code === 'ArrowDown' ? this.typed.later(value) : event.code === 'Tab' && !event.shiftKey ? completed(value) : null
    // Tab with nothing to complete goes on to the next button, as everywhere.
    if (next === null || (event.code === 'Tab' && next === value)) return
    event.preventDefault()
    this.line.value = next
    this.line.setSelectionRange(next.length, next.length)
  }
}
