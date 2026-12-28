import { Input, type Action } from '../../player/input'
import type { PadKind } from '../../player/pad'
import { PadControls, type PanelPress, type Place } from '../../player/padControls'
import type { Steering } from '../../player/touchStick'
import { Controllers } from '../../ui/controllers'
import type { Device } from '../../ui/device'
import type { Situation } from '../../ui/hints'
import type { SteamNote } from '../../ui/messages'
import { ScreenLight } from '../../ui/screenLight'
import { touchButtons } from '../../ui/touchButtons'
import { TouchControls } from '../../ui/touchControls'

export interface DeviceCallbacks {
  readonly onAction: (action: Action) => void
  readonly onSlot: (slot: number) => void
  /** The next thing in the backpack, or the one before. */
  readonly onNextSlot: (step: 1 | -1) => void
  /** Somebody walks through an open panel with a controller. */
  readonly onPanel: (press: PanelPress) => void
  readonly onScroll: (pixels: number) => void
  /** Called for every picture while a controller is in use. */
  readonly onPad: () => void
  readonly onSteam: (state: SteamNote) => void
  /** Somebody presses buttons on a controller that this browser does not know. */
  readonly onUnknown: () => void
}

/** Everything the player can hold or touch: keys and mouse, a touch screen, controllers. All of them end up in the same actions and the same `Input`. */
export class Devices {
  readonly input: Input
  private readonly touch: TouchControls
  private readonly pad: PadControls
  private readonly controllers: Controllers
  private readonly screenLight = new ScreenLight()
  /** What the player uses at the moment. A tablet can have a keyboard and a controller as well: the last thing used counts. */
  private inUse: Device

  constructor(canvas: HTMLCanvasElement, private readonly page: HTMLElement, private readonly handheld: boolean, private readonly callbacks: DeviceCallbacks) {
    const { onAction, onSlot, onNextSlot, onPanel, onScroll, onSteam, onUnknown } = callbacks
    const input = new Input(canvas, onAction, onSlot, () => this.use('keys'))
    const walking = { onSteer: (steering: Steering) => input.steer(steering), onJump: () => input.jump(), onCrouch: (on: boolean) => input.crouch(on), onAction }
    this.input = input
    this.touch = new TouchControls(canvas, { ...walking, onLook: (dx, dy) => input.drag(dx, dy) })
    this.pad = new PadControls({ ...walking, onLook: (yaw, pitch) => input.turn(yaw, pitch), onSlot: onNextSlot, onPanel, onScroll, onUse: () => this.usePad() })
    this.controllers = new Controllers({ onSteam, onUnknown })
    this.inUse = handheld ? 'touch' : 'keys'
    this.follow()
    addEventListener('pointerdown', ({ pointerType }) => { if (pointerType !== 'pen') this.use(pointerType === 'touch' ? 'touch' : 'keys') }, { capture: true })
  }

  get now(): Device { return this.inUse }
  /** The controller that is there, also while the player uses keys and mouse. Whoever touches the screen holds none. */
  get controller(): PadKind | null { return this.inUse === 'touch' ? null : this.controllers.kind }
  /** The buttons on a touch screen. */
  get buttons(): HTMLElement { return this.touch.root }
  /** The browser can talk to a Steam Controller. */
  get knowsSteam(): boolean { return this.controllers.knowsSteam }
  connectSteam(): void { this.controllers.connectSteam() }

  /** Once for every picture, `seconds` after the last one: nobody tells the page when a stick moves. */
  poll(seconds: number, place: Place): void { this.pad.poll(this.controllers.read(seconds), seconds, place) }

  update(situation: Situation, playing: boolean): void { this.touch.update(playing && this.inUse === 'touch', touchButtons(situation)) }

  /** Somebody watches without touching anything: the screen must not go dark. May be called for every picture. */
  keepAwake(): void { this.screenLight.keep() }

  /** Forget what fingers are holding, on the screen and on a controller. */
  release(): void {
    this.touch.release()
    this.pad.release()
  }

  private usePad(): void {
    this.use('pad')
    this.screenLight.keep()
    this.callbacks.onPad()
  }

  private use(device: Device): void {
    if (device === this.inUse) return
    this.inUse = device
    // Whatever a finger, a key or a button was holding is let go.
    this.callbacks.onAction('cancel')
    this.follow()
  }

  /** Hints and texts follow the attribute on the page. */
  private follow(): void {
    this.page.dataset.device = this.inUse
    // With a controller the keys stay within reach, except on a phone, which would bring up its own keyboard.
    this.input.useKeyboard(this.inUse === 'keys' || (this.inUse === 'pad' && !this.handheld))
  }
}
