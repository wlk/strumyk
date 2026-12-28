import { clamp } from '../core/math'
import { NO_WAY, pullOf, type PadButton, type PadState, type Way } from './pad'
import { Trackball } from './trackball'

/**
 * The Steam Controller of 2015. To the computer it is a mouse and a keyboard; what its sticks, pads and buttons really do
 * only shows in a report of its own. Layout and commands as in the drivers of SDL (SDL_hidapi_steam.c, zlib licence) and
 * Linux (hid-steam.c), and tried with a real one.
 */
export const STEAM = { vendor: 0x28de, receiver: 0x1142, cable: 0x1102, usagePage: 0xff00 } as const

/** Reports to the controller always have this many bytes. */
const REPORT_LENGTH = 64
const command = (...bytes: readonly number[]): Uint8Array<ArrayBuffer> => {
  const report = new Uint8Array(REPORT_LENGTH)
  report.set(bytes)
  return report
}

const CLEAR_MAPPINGS = 0x81
const DEFAULT_MAPPINGS = 0x85
const SET_SETTINGS = 0x87
const DEFAULT_SETTINGS = 0x8e
const RADIO_STATE = 0xb4
/** What the two pads do by themselves: a setting for each, a number of two bytes. */
const PAD_MODE = { left: 7, right: 8, nothing: 7 } as const

/** The receiver answers with a report that says whether a controller is on. */
export const ASK_RADIO = command(RADIO_STATE)
/** The controller stops moving the mouse and pressing keys. It forgets this when it is switched off. */
export const TAKE_OVER = [command(CLEAR_MAPPINGS), command(SET_SETTINGS, 6, PAD_MODE.left, PAD_MODE.nothing, 0, PAD_MODE.right, PAD_MODE.nothing, 0)] as const
/** And is mouse and keyboard again, for everything outside of the game. Neither order depends on the other one. */
export const HAND_BACK = [command(DEFAULT_MAPPINGS), command(DEFAULT_SETTINGS)] as const

/** Bytes of a report. Numbers of several bytes begin with the lowest. */
const AT = { version: 0, type: 2, event: 4, buttons: 8, leftTrigger: 11, rightTrigger: 12, leftX: 16, leftY: 18, rightX: 20, rightY: 22, end: 24 } as const
const VERSION = 1
const TYPE = { state: 1, radio: 3 } as const
const RADIO_OFF = 1

/** There is no right stick: the click of the right pad, which looks around as well, takes its place. */
const BUTTONS: Readonly<Partial<Record<PadButton, number>>> = {
  rb: 1 << 2, lb: 1 << 3, y: 1 << 4, b: 1 << 5, x: 1 << 6, a: 1 << 7, view: 1 << 12, menu: 1 << 14, leftGrip: 1 << 15, rightGrip: 1 << 16, rightStick: 1 << 18, stick: 1 << 22,
}
/** The triggers click at the end of their way. The left pad and the stick share their bytes: `leftTouch` says whose they are. */
const BIT = { rightClick: 1 << 0, leftClick: 1 << 1, leftPadClick: 1 << 17, leftTouch: 1 << 19, rightTouch: 1 << 20, stickAndPad: 1 << 23 } as const
/** A trigger that is fully pulled, just before it clicks. */
const FULL_TRIGGER = 200
const RIM = 32767
/** The pads are built in at this angle, for the way a thumb moves. Radians. */
const TILT = 15 * Math.PI / 180
/** Clicks closer to the middle of the left pad have no direction. */
const CENTRE = 0.3

/** `state`: something was pressed or moved. The others tell whether the controller is switched on. */
export type SteamNews = 'connected' | 'disconnected' | 'state' | null

const turned = ({ x, y }: Way, angle: number): Way => {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
  return { x: cos * x - sin * y, y: sin * x + cos * y }
}

/** The left pad as a D-pad: the four directions of a click. */
const clicked = (at: Way): PadButton | null => {
  if (pullOf(at) < CENTRE) return null
  return Math.abs(at.x) > Math.abs(at.y) ? (at.x > 0 ? 'right' : 'left') : at.y > 0 ? 'down' : 'up'
}

/** Understands the reports of one controller and remembers its state: it only sends one when something changes. */
export class SteamReports {
  private buttons = 0
  private triggers: PadState['triggers'] = { lt: 0, rt: 0 }
  private stick = NO_WAY
  private leftPad = NO_WAY
  private ball = new Trackball()

  read(report: DataView): SteamNews {
    if (report.byteLength < AT.end || report.getUint16(AT.version, true) !== VERSION) return null
    const type = report.getUint8(AT.type)
    if (type === TYPE.radio) {
      this.forget()
      return report.getUint8(AT.event) === RADIO_OFF ? 'disconnected' : 'connected'
    }
    if (type !== TYPE.state) return null
    this.readButtons(report)
    this.readLeft(report)
    this.readRight(report)
    return 'state'
  }

  /** How things are now. `seconds` since the last time, for the pad that rolls on. */
  take(seconds: number): PadState {
    const has = (bit: number): boolean => (this.buttons & bit) !== 0
    const pressed = new Set((Object.keys(BUTTONS) as (keyof typeof BUTTONS)[]).filter((name) => has(BUTTONS[name]!)))
    const onPad = has(BIT.leftTouch) || has(BIT.stickAndPad)
    // Without a finger on the pad, older controllers mean the stick.
    const direction = !has(BIT.leftPadClick) ? null : onPad ? clicked(this.leftPad) : 'stick'
    if (direction) pressed.add(direction)
    return { move: this.stick, look: NO_WAY, swipe: this.ball.take(seconds), triggers: this.triggers, pressed }
  }

  /** A controller that was switched off holds nothing. */
  forget(): void {
    this.buttons = 0
    this.triggers = { lt: 0, rt: 0 }
    this.stick = this.leftPad = NO_WAY
    this.ball = new Trackball()
  }

  private readButtons(report: DataView): void {
    // Only three bytes belong to the buttons, the fourth is a trigger.
    this.buttons = report.getUint32(AT.buttons, true) & 0xffffff
    const pulled = (at: number, click: number): number => (this.buttons & click ? 1 : clamp(report.getUint8(at) / FULL_TRIGGER, 0, 1))
    this.triggers = { lt: pulled(AT.leftTrigger, BIT.leftClick), rt: pulled(AT.rightTrigger, BIT.rightClick) }
  }

  private readLeft(report: DataView): void {
    const at = this.wayAt(report, AT.leftX, AT.leftY)
    if (!(this.buttons & BIT.leftTouch)) this.stick = at
    else {
      this.leftPad = turned(at, TILT)
      // With both in use the reports take turns; otherwise nobody holds the stick.
      if (!(this.buttons & BIT.stickAndPad)) this.stick = NO_WAY
    }
  }

  private readRight(report: DataView): void {
    if (!(this.buttons & BIT.rightTouch)) return this.ball.lift()
    const { x, y } = turned(this.wayAt(report, AT.rightX, AT.rightY), -TILT)
    this.ball.touch(x, y)
  }

  /** Up is positive in the reports, but not in the game. */
  private wayAt(report: DataView, x: number, y: number): Way {
    return { x: clamp(report.getInt16(x, true) / RIM, -1, 1), y: clamp(-report.getInt16(y, true) / RIM, -1, 1) }
  }
}
