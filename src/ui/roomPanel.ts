import { cleanName, madeUpName, NAME_LENGTH } from '../config/playerName'
import type { RoomState } from '../game/rooms'
import type { Invitation } from '../net/invitation'
import { MOST_PLAYERS } from '../net/wire'
import { isName } from '../net/words'
import { el, onTap, show } from './dom'
import { ROOM_PROBLEMS } from './messages'
import { drawCode } from './qr'

export interface RoomCallbacks {
  readonly onStart: () => void
  readonly onJoin: (invitation: Invitation) => void
  readonly onLeave: () => void
  readonly onLock: (on: boolean) => void
  /** The player wants to be called this. It is a name already. */
  readonly onName: (name: string) => void
}

const COPIED_SECONDS = 4
const EXAMPLE = 'fast-spring-duck-sings'
const button = (text: string, id: string): HTMLButtonElement => el('button', { type: 'button', 'data-testid': id }, text)
/** What people type: capitals, spaces around it, and spaces where the hyphens belong. */
const tidy = (typed: string): string => typed.trim().toLowerCase().replace(/[\s_]+/g, '-')

/** The part of the settings for walking with others: open a room, pass its address on, enter one, leave. */
export class RoomPanel {
  private readonly start = button('Open a room', 'room-start')
  private readonly nameField = el('input', { type: 'text', 'data-testid': 'room-name', placeholder: EXAMPLE, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-label': 'Name of the room' })
  private readonly keyField = el('input', { type: 'text', 'data-testid': 'room-key', placeholder: 'password, if it has one', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-label': 'Password of the room' })
  private readonly enter = button('Enter', 'room-join')
  private readonly alone = el('div', { class: 'room-part' },
    el('p', {}, `Up to ${MOST_PLAYERS} can walk in the same forest. Open a room, and send its address to the others.`), this.start,
    // Typing brings up the keyboard of a phone and moves the page, and nobody types with a controller: there, rooms are entered by their address.
    el('form', { class: 'room-enter keys-only' }, el('span', {}, 'Or enter a room by its name:'), this.nameField, this.keyField, this.enter),
    el('p', { class: 'touch-only pad-only' }, 'To enter a room, open its address, or scan its code with the camera.'),
  )
  private readonly ownName = el('input', { type: 'text', 'data-testid': 'player-name', maxlength: String(NAME_LENGTH), autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your name' })
  private readonly ownNameShown = el('output', { class: 'touch-only pad-only', 'data-testid': 'player-name-shown' })
  private readonly another = button('Another name', 'player-name-new')
  // Typing brings up the keyboard of a phone, and nobody types with a controller: there, names are made up until one fits.
  private readonly naming = el('form', { class: 'room-naming' },
    el('span', {}, 'Your name. The others read it over your head, and it decides what you wear:'),
    el('span', { class: 'keys-only' }, this.ownName), this.ownNameShown, this.another,
  )
  private name = ''
  /** The status says that what was typed is no name. */
  private nameRefused = false
  private readonly cancel = button('Cancel', 'room-cancel')
  private readonly entering = el('div', { class: 'room-part' }, el('p', {}, 'Looking for the room…'), this.cancel)
  private readonly title = el('p', { class: 'room-title', 'data-testid': 'room-current' })
  private readonly address = el('output', { class: 'room-address', 'data-testid': 'room-address' })
  private readonly copy = button('Copy the address', 'room-copy')
  private readonly showCode = button('Show a code to scan', 'room-code')
  private readonly code = el('canvas', { class: 'room-qr', 'data-testid': 'room-qr', role: 'img', 'aria-label': 'Code with the address of the room', hidden: '' })
  private readonly password = el('p', { 'data-testid': 'room-password' })
  private readonly lock = button('', 'room-lock')
  private readonly leave = button('Leave the room', 'room-leave')
  private readonly together = el('div', { class: 'room-part' },
    this.title, this.address, el('div', { class: 'options' }, this.copy, this.showCode), this.code, this.password, el('div', { class: 'options' }, this.lock, this.leave),
  )
  private readonly status = el('p', { class: 'room-status', role: 'status', 'data-testid': 'room-status', hidden: '' })
  readonly root = el('fieldset', { class: 'room', 'data-testid': 'room', hidden: '' }, el('legend', {}, 'Walk together'), this.naming, this.alone, this.entering, this.together, this.status)
  private state: RoomState | null = null
  private url: string | null = null
  private copied: ReturnType<typeof setTimeout> | null = null
  private codeShown = false

  constructor(private readonly callbacks: RoomCallbacks) {
    onTap(this.start, () => callbacks.onStart())
    onTap(this.cancel, () => callbacks.onLeave())
    onTap(this.leave, () => callbacks.onLeave())
    onTap(this.lock, () => callbacks.onLock(!this.state?.locked))
    onTap(this.copy, () => void this.copyAddress())
    onTap(this.showCode, () => this.toggleCode(!this.codeShown))
    this.alone.querySelector('form')!.addEventListener('submit', (event) => {
      event.preventDefault()
      this.join()
    })
    this.enter.setAttribute('type', 'submit')
    onTap(this.another, () => callbacks.onName(madeUpName()))
    this.ownName.addEventListener('change', () => this.rename())
    this.naming.addEventListener('submit', (event) => {
      event.preventDefault()
      this.rename()
    })
  }

  private rename(): void {
    const name = cleanName(this.ownName.value)
    if (name && name !== this.name) return this.callbacks.onName(name)
    this.ownName.value = this.name
    if (name) return
    this.nameRefused = true
    this.say(`A name has letters or digits, ${NAME_LENGTH} at most. Yours stays ${this.name}.`, true)
  }

  /** The name of the player as it is now. What is being typed is left alone until it is done. */
  syncName(name: string): void {
    const renamed = name !== this.name
    this.name = name
    this.ownNameShown.textContent = name
    if (renamed || document.activeElement !== this.ownName) this.ownName.value = name
    if (!renamed || !this.nameRefused) return
    this.nameRefused = false
    this.say('')
  }

  private say(text: string, isError = false): void {
    this.status.textContent = text
    this.status.classList.toggle('error', isError)
    show(this.status, text !== '')
  }

  private join(): void {
    const [room, key] = [tidy(this.nameField.value), tidy(this.keyField.value)]
    if (!isName(room) || (key !== '' && !isName(key))) return this.say(`Names of rooms and passwords are four words, like ${EXAMPLE}.`, true)
    this.callbacks.onJoin({ room, key: key === '' ? null : key })
  }

  private async copyAddress(): Promise<void> {
    if (!this.url) return
    try {
      await navigator.clipboard.writeText(this.url)
      this.say('The address is copied. Whoever opens it comes into this room.')
    } catch {
      // Not every browser lets a page write to the clipboard: the address stands above, to be marked and copied by hand.
      this.say('The browser did not let the game copy. Mark the address above and copy it yourself.', true)
    }
    if (this.copied !== null) clearTimeout(this.copied)
    this.copied = setTimeout(() => this.say(''), COPIED_SECONDS * 1000)
  }

  private toggleCode(on: boolean): void {
    this.codeShown = on && this.url !== null
    show(this.code, this.codeShown)
    this.showCode.setAttribute('aria-pressed', String(this.codeShown))
    if (this.codeShown && this.url) drawCode(this.code, this.url)
  }

  /** `url` is the address that brings others into the room. Nothing is shown before the first call: without a relay there are no rooms. */
  sync(state: RoomState, url: string | null): void {
    const before = this.state
    this.state = state
    this.url = url
    show(this.root, true)
    show(this.alone, state.status === 'alone')
    show(this.entering, state.status === 'entering')
    show(this.together, state.status === 'together')
    if (state.problem) this.say(ROOM_PROBLEMS[state.problem], true)
    else if (before?.status !== state.status) this.say('')
    if (state.status !== 'together') return this.toggleCode(false)
    this.title.textContent = `${state.name} · ${state.players === 1 ? 'you are alone in it' : `${state.players} of ${MOST_PLAYERS} walkers`}`
    this.address.textContent = url ?? ''
    this.password.textContent = !state.locked ? 'Anybody with the address can come in.'
      : state.key ? `Password: ${state.key}. It is part of the address.`
        : 'The room has a new password. Only the walker who is in it longest can pass it on.'
    this.lock.textContent = state.locked ? 'Remove the password' : 'Add a password'
    show(this.lock, state.isHost)
    if (this.codeShown) this.toggleCode(true)
  }
}
