import type { PadState } from '../player/pad'
import { ASK_RADIO, HAND_BACK, STEAM, SteamReports, TAKE_OVER } from '../player/steamController'

/** The part of WebHID that is needed here. TypeScript does not know it, because only Chrome and its relatives have it. */
export interface HidDevice {
  readonly vendorId: number
  readonly productId: number
  readonly opened: boolean
  readonly collections: readonly { readonly usagePage?: number }[]
  open(): Promise<void>
  sendFeatureReport(id: number, data: Uint8Array<ArrayBuffer>): Promise<void>
  addEventListener(type: 'inputreport', listener: (event: { readonly data: DataView }) => void): void
}
export interface Hid {
  /** What the player has allowed before. */
  getDevices(): Promise<readonly HidDevice[]>
  /** Lets the player choose. Browsers want a click for that. */
  requestDevice(options: { readonly filters: readonly Readonly<Record<string, number>>[] }): Promise<readonly HidDevice[]>
  addEventListener(type: 'connect' | 'disconnect', listener: (event: { readonly device: HidDevice }) => void): void
}
/** Null in browsers without WebHID. */
export const hidOf = (browser: Navigator): Hid | null => (browser as { readonly hid?: Hid }).hid ?? null

/** `asleep`: the receiver is there, but no controller is switched on. `failed`: something else holds it. */
export type SteamState = 'none' | 'asleep' | 'ready' | 'failed'

const PRODUCTS: readonly number[] = [STEAM.receiver, STEAM.cable]
const FILTERS = PRODUCTS.map((productId) => ({ vendorId: STEAM.vendor, productId, usagePage: STEAM.usagePage }))
/** The report number of devices that do not number their reports. */
const UNNUMBERED = 0
/**
 * While the receiver waits for an answer over the radio it refuses everything else. That took up to 35 milliseconds with a
 * real one. Orders that need no answer, three in a row, it took at once.
 */
const BUSY = { tries: 60, pause: 4 } as const

/** Mouse and keyboard of the same receiver are devices of their own. They stay with the computer. */
const isController = ({ vendorId, productId, collections }: HidDevice): boolean =>
  vendorId === STEAM.vendor && PRODUCTS.includes(productId) && collections.some(({ usagePage }) => usagePage === STEAM.usagePage)

const NONE: readonly PadState[] = []
const pause = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds))

/** One place for a controller: the receiver has four of them, a cable one. */
class SteamPort {
  private readonly reports = new SteamReports()
  /** Counts the orders to the controller, so that the tries of an old one end when a new one comes. */
  private order = 0
  private gone = false
  awake = false

  constructor(private readonly device: HidDevice, private holding: boolean, private readonly onChange: () => void) {}

  async open(): Promise<void> {
    if (!this.device.opened) await this.device.open()
    if (this.gone) return
    this.device.addEventListener('inputreport', ({ data }) => this.hear(data))
    if (this.device.productId === STEAM.receiver) this.tell([ASK_RADIO])
    else this.wake()
  }

  /** Whether the game has the controller, or the rest of the computer. */
  hold(on: boolean): void {
    if (on === this.holding) return
    this.holding = on
    this.reports.forget()
    if (this.awake) this.tell(on ? TAKE_OVER : HAND_BACK)
  }

  take(seconds: number): PadState { return this.reports.take(seconds) }

  /** The device was pulled out. */
  end(): void {
    this.gone = true
    this.awake = false
    this.order++
  }

  private hear(data: DataView): void {
    const news = this.reports.read(data)
    if (news === 'disconnected') {
      this.awake = false
      this.onChange()
    } else if (news === 'connected' || (news && !this.awake)) this.wake()
  }

  /** Somebody has switched the controller on. It knows nothing any more of what it was told before. */
  private wake(): void {
    this.awake = true
    if (this.holding) this.tell(TAKE_OVER)
    this.onChange()
  }

  /** All at once: when the page is being closed there is no time to wait for the first one. */
  private tell(commands: readonly Uint8Array<ArrayBuffer>[]): void {
    const order = ++this.order
    for (const command of commands) void this.send(command, order)
  }

  private async send(command: Uint8Array<ArrayBuffer>, order: number): Promise<void> {
    for (let tries = 1; order === this.order; tries++) {
      try {
        return await this.device.sendFeatureReport(UNNUMBERED, command)
      } catch (error) {
        if (tries < BUSY.tries) await pause(BUSY.pause)
        else return console.warn('The Steam Controller does not listen.', error)
      }
    }
  }
}

/** Steam Controllers without Steam. Browsers do not count them as controllers, so they are read directly, if the player allows it. */
export class SteamLink {
  private readonly ports = new Map<HidDevice, SteamPort>()
  private holding = false
  private failed = false
  private known: SteamState = 'none'

  constructor(private readonly hid: Hid, private readonly onChange: (state: SteamState) => void) {
    hid.addEventListener('connect', ({ device }) => void this.add([device]))
    hid.addEventListener('disconnect', ({ device }) => {
      this.ports.get(device)?.end()
      this.ports.delete(device)
      this.tell()
    })
  }

  get state(): SteamState { return this.known }

  /** Uses what the player has allowed before. */
  async start(): Promise<void> { await this.add(await this.hid.getDevices()) }

  /** The browser shows what is plugged in. Nothing changes if the player chooses nothing. */
  async ask(): Promise<void> { await this.add(await this.hid.requestDevice({ filters: FILTERS })) }

  /** The page has the focus, or has lost it: then the controller moves the mouse again, as everywhere else. */
  hold(on: boolean): void {
    this.holding = on
    for (const port of this.ports.values()) port.hold(on)
  }

  read(seconds: number): readonly PadState[] {
    if (!this.holding || this.known !== 'ready') return NONE
    return [...this.ports.values()].filter(({ awake }) => awake).map((port) => port.take(seconds))
  }

  private async add(devices: readonly HidDevice[]): Promise<void> {
    const fresh = devices.filter((device) => isController(device) && !this.ports.has(device))
    if (fresh.length === 0) return
    this.failed = false
    await Promise.all(fresh.map(async (device) => {
      const port = new SteamPort(device, this.holding, () => this.tell())
      this.ports.set(device, port)
      try {
        await port.open()
      } catch (error) {
        // Pulled out in the meantime: nothing is wrong with it.
        if (this.ports.get(device) !== port) return
        console.warn('The Steam Controller could not be opened.', error)
        this.ports.delete(device)
        this.failed = true
      }
    }))
    this.tell()
  }

  private tell(): void {
    const ports = [...this.ports.values()]
    const state = ports.some(({ awake }) => awake) ? 'ready' : ports.length > 0 ? 'asleep' : this.failed ? 'failed' : 'none'
    if (state === this.known) return
    this.known = state
    this.onChange(state)
  }
}
