import { clamp } from '../core/math'
import { el } from '../ui/dom'
import { DoubleTap } from './doubleTap'
import { IDLE, type MoveIntent } from './player'

export type Action =
  | 'use' | 'kick' | 'primaryStart' | 'primaryEnd' | 'cancel' | 'secondary' | 'drop' | 'stow' | 'nextSeason' | 'nextWeather' | 'backpack' | 'menu'

const MOVE_KEYS: Record<string, readonly [forward: number, right: number]> = {
  KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, -1], KeyD: [0, 1],
}
const TURN_KEYS: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1 }
const PRESS: Readonly<Record<string, Action>> = {
  KeyE: 'use', KeyX: 'kick', KeyF: 'primaryStart', KeyG: 'secondary', KeyQ: 'drop', KeyR: 'stow', KeyN: 'nextSeason', KeyB: 'nextWeather',
}
/** These also work while a panel is open. */
const PANEL_KEYS: Readonly<Record<string, Action>> = { Escape: 'menu', Tab: 'menu', KeyM: 'menu', KeyI: 'backpack' }
const SLOT_KEY = /^Digit([1-8])$/
const CONTROL_KEYS = ['ControlLeft', 'ControlRight'] as const
const CROUCH_KEYS = [...CONTROL_KEYS, 'KeyC'] as const
const SLOW_KEYS = ['ShiftLeft', 'ShiftRight'] as const
const TURN_SPEED = 1.9
const MOUSE = 0.0021
const MAX_PITCH = 1.45

/** Keyboard and mouse. Everything works from the keyboard alone; the mouse looks around. */
export class Input {
  yaw = 0
  pitch = -0.08
  sensitivity = 1
  private enabled = false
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

  constructor(private readonly canvas: HTMLElement, private readonly onAction: (action: Action) => void, private readonly onSlot: (index: number) => void) {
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
    if (on) this.catcher.focus({ preventScroll: true })
    else {
      this.release()
      this.catcher.blur()
    }
  }

  /** Something else on the page took the keyboard, or an extension used Escape to leave the text field. */
  private readonly focusLost = (): void => {
    if (this.enabled && document.hasFocus()) this.onAction('menu')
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
    let [forward, right] = [0, 0]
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
      forward: clamp(forward, -1, 1), right: clamp(right, -1, 1), run: this.dash.active, slow: this.holds(SLOW_KEYS), crouch: this.holds(CROUCH_KEYS), jump, yaw: this.yaw,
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
    const known = code in MOVE_KEYS || code in TURN_KEYS || code in PRESS || code === 'Space' || SLOT_KEY.test(code) || (CROUCH_KEYS as readonly string[]).includes(code)
    return !this.enabled || !(known || code.startsWith('Shift') || code.startsWith('Page') || (code in PANEL_KEYS && code !== 'Tab'))
  }

  look(dYaw: number, dPitch: number): void {
    this.yaw += dYaw
    this.pitch = clamp(this.pitch + dPitch, -MAX_PITCH, MAX_PITCH)
  }

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (this.isShortcut(event)) return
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
    if (this.held.delete(event.code) && event.code === 'KeyF') this.onAction('primaryEnd')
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
