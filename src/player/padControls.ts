import type { Action } from './input'
import { eased, lookRate, MEANT, mergePads, NO_PAD, padSteer, pullOf, type PadButton, type PadState, type Way } from './pad'
import { NO_STEERING, type Steering } from './touchStick'

/** Where the buttons work: walking, in the settings or the backpack, or nowhere, while the game loads. */
export type Place = 'forest' | 'panel' | 'nowhere'
export type Direction = 'up' | 'down' | 'left' | 'right'
export type PanelPress = Direction | 'press' | 'back'

export interface PadCallbacks {
  /** Somebody plays with a controller: hints and texts are for it now. Called again and again. */
  readonly onUse: () => void
  readonly onSteer: (steering: Steering) => void
  /** The view turns by this, radians. */
  readonly onLook: (yaw: number, pitch: number) => void
  readonly onJump: () => void
  readonly onCrouch: (on: boolean) => void
  /** The next or the previous thing in the backpack. */
  readonly onSlot: (step: 1 | -1) => void
  readonly onAction: (action: Action) => void
  readonly onPanel: (press: PanelPress) => void
  readonly onScroll: (pixels: number) => void
}

const PRESS: Readonly<Partial<Record<PadButton, Action>>> = {
  x: 'use', y: 'stow', rt: 'primaryStart', lt: 'secondary', rb: 'kick', rightStick: 'sit', up: 'prop', down: 'drop', view: 'backpack', menu: 'menu',
}
/** What ends when its button is let go. */
const LET_GO: Readonly<Partial<Record<PadButton, Action>>> = { x: 'useEnd', rt: 'primaryEnd', rb: 'kickEnd' }
const JUMP: readonly PadButton[] = ['a', 'rightGrip']
const RUN: readonly PadButton[] = ['lb', 'leftGrip']
const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right']

/** A trigger is pulled from here on, and let go below the other one: in between it stays what it was, however much the finger trembles. */
const TRIGGER = { pulled: 0.4, released: 0.25 } as const
/** Radians that the view turns while a finger crosses half of a touch pad. */
const SWIPE = 1.4
/** Seconds until a direction that is held goes on by itself in a panel, and between its steps then. */
const REPEAT = { first: 0.4, next: 0.14 } as const
/** Pixels: per second with the stick at the rim, and for half of a touch pad. */
const SCROLL = { stick: 900, swipe: 320 } as const

/** One of the sticks, so far that somebody must mean it. */
const isPushed = ({ move, look }: PadState): boolean => pullOf(move) > MEANT || pullOf(look) > MEANT
const same = (a: Steering, b: Steering): boolean => a.forward === b.forward && a.right === b.right && a.slow === b.slow && a.run === b.run

/** Turns what fingers do on a controller into what the player does. It uses the same actions as keys and touch. */
export class PadControls {
  private count = 0
  /** Somebody holds the controller. Until then its sticks do nothing: a worn one on the table must not disturb keys and touch. */
  private inHand = false
  private pressed: ReadonlySet<PadButton> = new Set()
  private steering = NO_STEERING
  /** Running after a click of the stick, until it no longer points ahead. */
  private sprinting = false
  private crouched = false
  /** A stick was pushed where nothing works, to end what somebody watched: both count again once they have been let go. */
  private leftOver = false
  /** The direction that is held in a panel. `walked`: it was held before the panel opened and does not count there. */
  private held: Direction | 'walked' | null = null
  private untilRepeat = 0

  constructor(private readonly callbacks: PadCallbacks) {}

  /** Once for every picture, `seconds` after the last one. */
  poll(pads: readonly PadState[], seconds: number, place: Place): void {
    const lost = pads.length < this.count
    if (pads.length === 0 && !lost) return
    this.count = pads.length
    const now = mergePads(pads)
    const before = this.pressed
    this.pressed = this.withTriggers(now)
    if (lost) {
      // Its battery is empty or the page lost the focus. Nobody has let go of anything: nothing may be thrown.
      this.release()
      this.callbacks.onAction('cancel')
      return
    }
    const fresh = [...this.pressed].filter((button) => !before.has(button))
    const ended = [...before].filter((button) => !this.pressed.has(button))
    if (fresh.length > 0 || isPushed(now) || pullOf(now.swipe) > 0) {
      // First, because changing the device lets go of everything.
      this.callbacks.onUse()
      this.inHand = true
    }
    this.leftOver = (place === 'nowhere' || this.leftOver) && isPushed(now)
    const meant = this.inHand && !this.leftOver ? now : NO_PAD
    if (place === 'forest') this.play(meant, fresh, ended, seconds)
    else if (place === 'panel') this.browse(meant, fresh, seconds)
  }

  /**
   * Let go of everything, because a panel has opened or the player has turned to keys or touch. Buttons that are down
   * count again only after the next press, and the sticks after a clear movement.
   */
  release(): void {
    this.inHand = false
    this.sprinting = false
    this.steer(NO_STEERING)
    this.crouch(false)
  }

  private withTriggers({ pressed, triggers }: PadState): ReadonlySet<PadButton> {
    const pulled = (['lt', 'rt'] as const).filter((name) => triggers[name] > (this.pressed.has(name) ? TRIGGER.released : TRIGGER.pulled))
    return new Set([...pressed, ...pulled])
  }

  private isDown(buttons: readonly PadButton[]): boolean { return buttons.some((button) => this.pressed.has(button)) }

  private play(now: PadState, fresh: readonly PadButton[], ended: readonly PadButton[], seconds: number): void {
    this.held = 'walked'
    for (const button of ended) {
      const action = LET_GO[button]
      if (action) this.callbacks.onAction(action)
    }
    for (const button of fresh) this.press(button)
    const steering = padSteer(now.move, this.sprinting || this.isDown(RUN))
    if (!steering.run) this.sprinting = false
    this.steer(steering)
    const rate = lookRate(now.look)
    const [yaw, pitch] = [rate.yaw * seconds - now.swipe.x * SWIPE, rate.pitch * seconds - now.swipe.y * SWIPE]
    if (yaw !== 0 || pitch !== 0) this.callbacks.onLook(yaw, pitch)
  }

  private press(button: PadButton): void {
    if (JUMP.includes(button)) this.callbacks.onJump()
    else if (button === 'b') this.crouch(!this.crouched)
    else if (button === 'stick') this.sprinting = true
    else if (button === 'left') this.callbacks.onSlot(-1)
    else if (button === 'right') this.callbacks.onSlot(1)
    const action = PRESS[button]
    if (action) this.callbacks.onAction(action)
  }

  /** Only what is new. */
  private steer(steering: Steering): void {
    if (same(steering, this.steering)) return
    this.steering = steering
    this.callbacks.onSteer(steering)
  }

  private crouch(on: boolean): void {
    if (on === this.crouched) return
    this.crouched = on
    this.callbacks.onCrouch(on)
  }

  private browse(now: PadState, fresh: readonly PadButton[], seconds: number): void {
    for (const button of fresh) {
      if (button === 'a') this.callbacks.onPanel('press')
      else if (button === 'b') this.callbacks.onPanel('back')
      else if (button === 'menu' || button === 'view') this.callbacks.onAction(PRESS[button]!)
    }
    this.goOn(this.directionOf(now.move), seconds)
    const pixels = eased(now.look).y * SCROLL.stick * seconds + now.swipe.y * SCROLL.swipe
    if (pixels !== 0) this.callbacks.onScroll(pixels)
  }

  private directionOf(stick: Way): Direction | null {
    const onPad = DIRECTIONS.find((direction) => this.pressed.has(direction))
    if (onPad || pullOf(stick) < MEANT) return onPad ?? null
    return Math.abs(stick.x) > Math.abs(stick.y) ? (stick.x > 0 ? 'right' : 'left') : stick.y > 0 ? 'down' : 'up'
  }

  private goOn(direction: Direction | null, seconds: number): void {
    if (direction === null) { this.held = null; return }
    if (this.held === 'walked') return
    if (direction !== this.held) {
      this.held = direction
      this.untilRepeat = REPEAT.first
    } else {
      this.untilRepeat -= seconds
      if (this.untilRepeat > 0) return
      this.untilRepeat += REPEAT.next
    }
    this.callbacks.onPanel(direction)
  }
}
