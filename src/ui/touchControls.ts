import type { Action } from '../player/input'
import { NO_STEERING, steer, type Steering } from '../player/touchStick'
import { canFillScreen, toggleFullScreen } from './device'
import { el, onTap, show } from './dom'
import { drawing } from './icons'
import type { TouchButton, TouchLabels } from './touchButtons'

/** Share of the width, from the left, where a finger walks. Everywhere else it looks around. */
const WALK_SIDE = 0.45

export interface TouchCallbacks {
  readonly onSteer: (steering: Steering) => void
  /** The view was dragged by this many pixels. */
  readonly onLook: (dx: number, dy: number) => void
  readonly onJump: () => void
  readonly onCrouch: (on: boolean) => void
  readonly onAction: (action: Action) => void
}

interface Finger { readonly id: number; readonly x: number; readonly y: number }
const fingerOf = ({ pointerId, clientX, clientY }: PointerEvent): Finger => ({ id: pointerId, x: clientX, y: clientY })

const BAR = {
  menu: 'M6 9H26M6 16H26M6 23H26',
  backpack: 'M8 28V14a8 8 0 0 1 16 0v14ZM12 7V6a4 4 0 0 1 8 0v1M12 19h8v5h-8Z',
  screen: 'M5 12V5h7M20 5h7v7M27 20v7h-7M12 27H5v-7',
} as const

/** A stick for the left thumb, looking around and buttons for the right one. Only shown on touch screens. */
export class TouchControls {
  private readonly knob = el('i')
  private readonly stick = el('div', { class: 'stick', 'data-testid': 'stick' }, this.knob)
  private readonly buttons: Readonly<Record<TouchButton, HTMLButtonElement>>
  readonly root: HTMLElement
  /** Where the walking finger came down, and where the looking one was last. */
  private walking: Finger | null = null
  private looking: Finger | null = null
  /** Fingers on the buttons, where they were last. */
  private readonly pressing = new Map<TouchButton, Finger>()
  private crouched = false

  constructor(private readonly picture: HTMLElement, private readonly callbacks: TouchCallbacks) {
    const { onAction, onJump } = callbacks
    this.buttons = {
      use: this.button('use', () => onAction('use'), () => onAction('useEnd')),
      primary: this.button('primary', () => onAction('primaryStart'), () => onAction('primaryEnd')),
      secondary: this.button('secondary', () => onAction('secondary')),
      kick: this.button('kick', () => onAction('kick'), () => onAction('kickEnd')),
      prop: this.button('prop', () => onAction('prop')),
      drop: this.button('drop', () => onAction('drop')),
      stow: this.button('stow', () => onAction('stow')),
      sit: this.button('sit', () => onAction('sit')),
      jump: this.button('jump', onJump),
      crouch: this.button('crouch', () => this.crouch(!this.crouched)),
    }
    this.root = el('div', { class: 'touch', 'data-testid': 'touch' },
      this.stick, el('div', { class: 'actions' }, ...Object.values(this.buttons)),
      el('div', { class: 'bar' }, this.barButton('menu', 'Settings', () => onAction('menu')), this.barButton('backpack', 'Backpack', () => onAction('backpack')),
        ...(canFillScreen() ? [this.barButton('screen', 'Full screen', () => void toggleFullScreen())] : [])),
    )
    show(this.root, false)
    // A long press must not open a menu.
    this.root.addEventListener('contextmenu', (event) => event.preventDefault())
    // Without this iOS selects, magnifies and goes back a page, and every tap is repeated as a click of the mouse.
    picture.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false })
    picture.addEventListener('pointerdown', this.down)
    picture.addEventListener('pointermove', this.move)
    for (const type of ['pointerup', 'pointercancel'] as const) picture.addEventListener(type, this.up)
  }

  update(visible: boolean, labels: TouchLabels): void {
    if (this.root.hidden === visible) show(this.root, visible)
    if (!visible) return
    for (const [name, button] of Object.entries(this.buttons) as [TouchButton, HTMLButtonElement][]) {
      const label = labels[name]
      // A button does not vanish below the finger that holds it.
      const wanted = label !== null || button.classList.contains('down')
      if (button.hidden === wanted) show(button, wanted)
      if (label !== null && button.textContent !== label) button.textContent = label
    }
  }

  /** Let go of everything, for example because a panel has opened. */
  release(): void {
    this.looking = null
    this.stopWalking()
    this.crouch(false)
    this.pressing.clear()
    for (const button of Object.values(this.buttons)) button.classList.remove('down')
  }

  private crouch(on: boolean): void {
    this.crouched = on
    this.buttons.crouch.setAttribute('aria-pressed', String(on))
    this.callbacks.onCrouch(on)
  }

  /** Acts when the finger comes down, not when it leaves: that feels like a key. */
  private button(name: TouchButton, onDown: () => void, onUp?: () => void): HTMLButtonElement {
    const button = el('button', { type: 'button', class: name, tabindex: '-1', 'data-testid': `touch-${name}` })
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      this.pressing.set(name, fingerOf(event))
      button.classList.add('down')
      onDown()
    })
    // The thumb that digs, drags or aims a throw can look around at the same time.
    button.addEventListener('pointermove', (event) => {
      const last = this.pressing.get(name)
      if (!onUp || last?.id !== event.pointerId) return
      this.callbacks.onLook(event.clientX - last.x, event.clientY - last.y)
      this.pressing.set(name, fingerOf(event))
    })
    for (const type of ['pointerup', 'pointercancel'] as const) button.addEventListener(type, (event) => {
      if (this.pressing.get(name)?.id !== event.pointerId) return
      this.pressing.delete(name)
      button.classList.remove('down')
      // Taken away by the system, for example for a call: that is not letting go, and must not throw anything.
      if (type === 'pointercancel' && onUp) this.callbacks.onAction('cancel')
      else onUp?.()
    })
    return button
  }

  private barButton(name: keyof typeof BAR, label: string, onClick: () => void): HTMLButtonElement {
    const button = el('button', { type: 'button', tabindex: '-1', 'aria-label': label, 'data-testid': `touch-${name}` },
      drawing([{ d: BAR[name], stroke: 'currentColor', width: 2.4 }]))
    onTap(button, onClick)
    return button
  }

  private readonly down = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') return
    const finger = fingerOf(event)
    if (event.clientX < this.picture.clientWidth * WALK_SIDE) {
      if (!this.walking) this.startWalking(finger)
    } else this.looking ??= finger
  }

  private readonly move = (event: PointerEvent): void => {
    const finger = fingerOf(event)
    const { id, x, y } = finger
    if (this.walking?.id === id) this.pull(x - this.walking.x, y - this.walking.y)
    if (this.looking?.id !== id) return
    this.callbacks.onLook(x - this.looking.x, y - this.looking.y)
    this.looking = finger
  }

  private readonly up = ({ pointerId }: PointerEvent): void => {
    if (this.walking?.id === pointerId) this.stopWalking()
    if (this.looking?.id === pointerId) this.looking = null
  }

  /** The stick comes to the thumb, so nobody has to aim for it. */
  private startWalking(finger: Finger): void {
    this.walking = finger
    this.stick.classList.add('held')
    this.stick.style.translate = `calc(${finger.x}px - 50%) calc(${finger.y}px - 50%)`
  }

  private pull(dx: number, dy: number): void {
    const radius = this.stick.offsetWidth / 2
    if (radius === 0) return
    const steering = steer(dx, dy, radius)
    const share = Math.min(1, radius / Math.max(1, Math.hypot(dx, dy)))
    this.knob.style.translate = `${dx * share}px ${dy * share}px`
    this.stick.classList.toggle('run', steering.run)
    this.callbacks.onSteer(steering)
  }

  private stopWalking(): void {
    this.walking = null
    this.stick.classList.remove('held', 'run')
    this.stick.style.translate = this.knob.style.translate = ''
    this.callbacks.onSteer(NO_STEERING)
  }
}
