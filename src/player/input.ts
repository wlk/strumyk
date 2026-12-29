import { clamp } from '../core/math'
import { el } from '../ui/dom'
import { DoubleTap } from './doubleTap'
import { IDLE, type MoveIntent } from './player'
import { NO_STEERING, type Steering } from './touchStick'

/** What a key or a button can ask for, by the alphabet. What becomes of it stands in game/shell/commands.ts. */
export type Action =
  | 'backpack'
  | 'cancel'
  | 'drop'
  | 'kick'
  | 'kickEnd'
  | 'menu'
  | 'nextSeason'
  | 'nextWeather'
  | 'primaryEnd'
  | 'primaryStart'
  | 'prop'
  | 'secondary'
  | 'sit'
  | 'stow'
  | 'terminal'
  | 'use'
  | 'useEnd'

/** Forward and to the right. */
const MOVE_KEYS: Readonly<Record<string, readonly [forward: number, right: number]>> = {
  ArrowDown: [-1, 0],
  ArrowUp: [1, 0],
  KeyA: [0, -1],
  KeyD: [0, 1],
  KeyS: [-1, 0],
  KeyW: [1, 0],
}
const TURN_KEYS: Readonly<Record<string, number>> = { ArrowLeft: 1, ArrowRight: -1 }
/** The keys of the forest, by the alphabet. */
const PRESS: Readonly<Record<string, Action>> = {
  KeyB: 'nextWeather',
  KeyE: 'use',
  KeyF: 'primaryStart',
  KeyG: 'secondary',
  KeyN: 'nextSeason',
  KeyQ: 'drop',
  KeyR: 'stow',
  KeyV: 'prop',
  KeyX: 'kick',
  KeyZ: 'sit',
}
/** By what is written, not by the place of the key: it is somewhere else on every kind of keyboard. */
const TYPED: Readonly<Record<string, Action>> = { '/': 'terminal' }
/** What ends when its key is let go. */
const LET_GO: Readonly<Record<string, Action>> = {
  KeyE: 'useEnd',
  KeyF: 'primaryEnd',
  KeyX: 'kickEnd',
}
/** These also work while a panel is open. */
const PANEL_KEYS: Readonly<Record<string, Action>> = {
  Escape: 'menu',
  KeyI: 'backpack',
  KeyM: 'menu',
  Tab: 'menu',
}
const SLOT_KEY = /^Digit([1-8])$/
const CONTROL_KEYS = ['ControlLeft', 'ControlRight'] as const
const CROUCH_KEYS = [...CONTROL_KEYS, 'KeyC'] as const
const SLOW_KEYS = ['ShiftLeft', 'ShiftRight'] as const
const TURN_SPEED = 1.9
const MOUSE = 0.0021
/** Radians per pixel: one swipe across half a phone turns the player by about a quarter. */
const FINGER = 0.0055
const MAX_PITCH = 1.45

/** Somebody writes into a field of a panel. The letters belong there, and only Escape still leads out of it. */
const isWriting = ({ target, code }: KeyboardEvent): boolean => target instanceof HTMLInputElement && target.type === 'text' && code !== 'Escape'

/** Keyboard and mouse, and what the controls on a touch screen and a controller ask for. Everything works from the keyboard alone, by touch alone and with a controller alone. */
export class Input {
  yaw = 0
  pitch = -0.08
  sensitivity = 1
  private enabled = false
  private keys = true
  private thumb: Steering = NO_STEERING
  private ducked = false
  /**
   * Holds the keyboard focus while playing. Extensions with single-key shortcuts, such as Vimium,
   * would otherwise swallow F, G, N and the digits; they leave text fields alone.
   */
  readonly catcher = el('textarea', {
    class: 'keyboard', 'aria-label': 'Game controls', tabindex: '-1', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'none', 'data-testid': 'keyboard',
  })
  private readonly held = new Set<string>()
  /** Forward, tapped twice and held: run. */
  private readonly dash = new DoubleTap()
  private jumpQueued = false

  constructor(private readonly canvas: HTMLElement, private readonly onAction: (action: Action) => void, private readonly onSlot: (index: number) => void,
    /** A key of the game was pressed: there is a keyboard. */
    private readonly onKeyboard: () => void) {
    addEventListener('keydown', this.keyDown)
    addEventListener('keyup', this.keyUp)
    addEventListener('blur', this.release)
    addEventListener('beforeunload', this.beforeUnload)
    document.addEventListener('visibilitychange', this.release)
    document.addEventListener('mousemove', this.mouseMove)
    canvas.addEventListener('mousedown', this.mouseDown)
    this.catcher.addEventListener('blur', this.focusLost)
    addEventListener('mouseup', this.mouseUp)
    canvas.addEventListener('contextmenu', (event) => event.preventDefault())
  }

  /** Start or stop listening. */
  listen(on: boolean): void {
    this.enabled = on
    if (on) this.holdFocus()
    else {
      this.release()
      this.catcher.blur()
    }
  }

  /** On a touch screen the text field stays without focus: phones would zoom in on it or bring up their keyboard. */
  useKeyboard(on: boolean): void {
    this.keys = on
    if (!on) this.catcher.blur()
    else if (this.enabled) this.holdFocus()
  }

  private holdFocus(): void { if (this.keys) this.catcher.focus({ preventScroll: true }) }

  steer(thumb: Steering): void { this.thumb = thumb }
  crouch(on: boolean): void { this.ducked = on }
  jump(): void { this.jumpQueued = this.enabled }
  /** The view was dragged with a finger, by pixels. */
  drag(dx: number, dy: number): void { this.turn(-dx * FINGER, -dy * FINGER) }
  /** The view turns by this at normal look speed, radians. */
  turn(dYaw: number, dPitch: number): void { if (this.enabled) this.look(dYaw * this.sensitivity, dPitch * this.sensitivity) }

  /** Something else on the page took the keyboard, or an extension used Escape to leave the text field. */
  private readonly focusLost = (): void => {
    if (this.enabled && this.keys && document.hasFocus()) this.onAction('menu')
  }

  /** Forget held keys, so nobody keeps walking or digging after switching windows. */
  readonly release = (): void => {
    this.held.clear()
    this.dash.release()
    this.jumpQueued = false
    this.onAction('cancel')
  }

  intent(dt: number): MoveIntent {
    if (!this.enabled) return { ...IDLE, yaw: this.yaw }
    let { forward, right } = this.thumb
    for (const code of this.held) {
      const move = MOVE_KEYS[code]
      if (move) { forward += move[0]; right += move[1] }
      this.yaw += (TURN_KEYS[code] ?? 0) * TURN_SPEED * dt
    }
    if (this.held.has('PageUp')) this.look(0, TURN_SPEED * 0.6 * dt)
    if (this.held.has('PageDown')) this.look(0, -TURN_SPEED * 0.6 * dt)
    const jump = this.jumpQueued
    this.jumpQueued = false
    return {
      forward: clamp(forward, -1, 1), right: clamp(right, -1, 1), run: this.dash.active || this.thumb.run, slow: this.thumb.slow || this.holds(SLOW_KEYS),
      crouch: this.ducked || this.holds(CROUCH_KEYS), jump, yaw: this.yaw,
    }
  }

  private holds(codes: readonly string[]): boolean { return codes.some((code) => this.held.has(code)) }

  /** Outside macOS Ctrl+W closes the tab and pages cannot prevent it: at least let the browser ask first. */
  private readonly beforeUnload = (event: BeforeUnloadEvent): void => {
    if (this.enabled && this.holds(CONTROL_KEYS)) event.preventDefault()
  }

  /** Ctrl crouches while playing. Together with keys the game does not know it still belongs to the browser. */
  private isShortcut({ code, metaKey, altKey, ctrlKey }: KeyboardEvent): boolean {
    if (metaKey || altKey) return true
    if (!ctrlKey) return false
    return !this.enabled || !(this.isPlayKey(code) || code.startsWith('Shift') || code.startsWith('Page') || (code in PANEL_KEYS && code !== 'Tab'))
  }

  private isPlayKey(code: string): boolean {
    return code in MOVE_KEYS || code in TURN_KEYS || code in PRESS || code === 'Space' || SLOT_KEY.test(code) || (CROUCH_KEYS as readonly string[]).includes(code)
  }

  look(dYaw: number, dPitch: number): void {
    this.yaw += dYaw
    this.pitch = clamp(this.pitch + dPitch, -MAX_PITCH, MAX_PITCH)
  }

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (this.isShortcut(event) || isWriting(event)) return
    const typed = this.enabled ? TYPED[event.key] : undefined
    // Not any key: phones report their volume buttons as well.
    if (this.isPlayKey(event.code) || event.code in PANEL_KEYS || typed) this.onKeyboard()
    const panel = PANEL_KEYS[event.code]
    // Inside a panel Tab moves between the buttons as on every page.
    if (panel && (this.enabled || event.code !== 'Tab')) {
      if (event.code === 'Tab') event.preventDefault()
      if (!event.repeat) this.onAction(panel)
      return
    }
    if (!this.enabled) return
    // Nothing may be typed into the hidden field; function keys keep their meaning.
    if (event.key.length === 1 || event.code in MOVE_KEYS || event.code in TURN_KEYS || event.code.startsWith('Page')) event.preventDefault()
    if (event.repeat) return
    if (typed) return this.onAction(typed)
    this.held.add(event.code)
    if (event.code === 'Space') this.jumpQueued = true
    if (MOVE_KEYS[event.code]?.[0] === 1) this.dash.press(event.timeStamp)
    const slot = SLOT_KEY.exec(event.code)
    if (slot) this.onSlot(Number(slot[1]) - 1)
    const action = PRESS[event.code]
    if (action) this.onAction(action)
  }

  private readonly keyUp = (event: KeyboardEvent): void => {
    // macOS does not report keys that are let go while Command is down.
    if (event.code.startsWith('Meta')) this.release()
    if (MOVE_KEYS[event.code]?.[0] === 1) this.dash.release()
    const ended = LET_GO[event.code]
    if (this.held.delete(event.code) && ended) this.onAction(ended)
  }

  private readonly mouseMove = (event: MouseEvent): void => {
    const dragging = event.buttons === 1 && event.target === this.canvas
    if (!this.enabled || (document.pointerLockElement !== this.canvas && !dragging)) return
    this.look(-event.movementX * MOUSE * this.sensitivity, -event.movementY * MOUSE * this.sensitivity)
  }

  private readonly mouseDown = (event: MouseEvent): void => {
    // A click on the picture must not take the focus from the hidden field.
    if (this.enabled) event.preventDefault()
    if (!this.enabled || document.pointerLockElement !== this.canvas) return
    if (event.button === 0) this.onAction('primaryStart')
    if (event.button === 2) this.onAction('secondary')
  }

  private readonly mouseUp = (event: MouseEvent): void => {
    if (this.enabled && event.button === 0) this.onAction('primaryEnd')
  }
}
