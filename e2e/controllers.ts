import type { Page } from '@playwright/test'
import { CONNECTED, steamState, type Fingers } from '../tests/steamReports'

/** Numbers of the buttons in the standard layout, as an Xbox controller has them. */
export const XBOX = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, stick: 10, lookStick: 11, up: 12, down: 13, left: 14, right: 15 } as const
export type XboxButton = keyof typeof XBOX

interface Faked { mapping: string; connected: boolean; id: string; axes: number[]; buttons: { pressed: boolean; value: number }[] }
interface FakedSteam { send: (bytes: readonly number[]) => void; got: number[]; allowed: boolean }
declare global { interface Window { __gamepad?: Faked | null; __steam?: FakedSteam } }

/** Pictures until everybody has seen a change: controllers are read once for each. */
const SEEN = 3
const frames = (page: Page): Promise<void> => page.evaluate(async (count) => { for (let n = 0; n < count; n++) await new Promise(requestAnimationFrame) }, SEEN)

/** An Xbox controller that the tests hold. Nobody can plug in a real one here. */
export class FakeXbox {
  constructor(private readonly page: Page) {}

  /** Before the page is opened. */
  async plugIn(mapping = 'standard'): Promise<void> {
    await this.page.addInitScript((layout) => {
      window.__gamepad = { id: 'Xbox Wireless Controller', mapping: layout, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }
      navigator.getGamepads = () => [(window.__gamepad ?? null) as Gamepad | null, null, null, null]
    }, mapping)
  }

  async sticks(left: readonly [number, number], right: readonly [number, number] = [0, 0]): Promise<void> {
    await this.page.evaluate((axes) => { window.__gamepad!.axes = axes }, [...left, ...right])
    await frames(this.page)
  }

  async down(button: XboxButton): Promise<void> { await this.set(button, 1) }
  async up(button: XboxButton): Promise<void> { await this.set(button, 0) }
  async press(button: XboxButton): Promise<void> {
    await this.down(button)
    await this.up(button)
  }

  async pullOut(): Promise<void> {
    await this.page.evaluate(() => { window.__gamepad = null })
    await frames(this.page)
  }

  private async set(button: XboxButton, value: number): Promise<void> {
    await this.page.evaluate(([index, to]) => { window.__gamepad!.buttons[index!] = { pressed: to! > 0, value: to! } }, [XBOX[button], value])
    await frames(this.page)
  }
}

const bytesOf = (view: DataView): readonly number[] => [...new Uint8Array(view.buffer)]

/** The receiver of a Steam Controller as WebHID shows it. */
export class FakeSteamController {
  constructor(private readonly page: Page) {}

  /** Before the page is opened. `allowed`: the player has chosen it on an earlier visit. */
  async plugIn(allowed: boolean): Promise<void> {
    await this.page.addInitScript((before) => {
      const listeners: ((event: { data: DataView }) => void)[] = []
      const device = {
        vendorId: 0x28de, productId: 0x1142, opened: false, collections: [{ usagePage: 0xff00 }],
        async open() { this.opened = true },
        async sendFeatureReport(_: number, data: Uint8Array) { window.__steam!.got.push(data[0]!) },
        addEventListener: (_: string, listener: (event: { data: DataView }) => void) => { listeners.push(listener) },
      }
      window.__steam = { got: [], allowed: before, send: (bytes) => { for (const listener of listeners) listener({ data: new DataView(new Uint8Array(bytes).buffer) }) } }
      const hid = { getDevices: async () => (window.__steam!.allowed ? [device] : []), requestDevice: async () => [device], addEventListener: () => undefined }
      Object.defineProperty(navigator, 'hid', { value: hid, configurable: true })
    }, allowed)
  }

  /** Before the page is opened: the browser only lets the player choose right after a click or a key. */
  async wantClicks(): Promise<void> {
    await this.page.addInitScript(() => {
      const { hid } = navigator as unknown as { hid: { requestDevice: () => Promise<unknown> } }
      hid.requestDevice = async () => { throw new DOMException('Must be handling a user gesture to show a permission request.', 'SecurityError') }
    })
  }

  /** The player presses the Steam button. */
  switchOn(): Promise<void> { return this.send(CONNECTED) }
  fingers(fingers: Fingers): Promise<void> { return this.send(steamState(fingers)) }
  /** First bytes of everything the controller was told. */
  got(): Promise<readonly number[]> { return this.page.evaluate(() => window.__steam!.got) }

  private async send(report: DataView): Promise<void> {
    await this.page.evaluate((bytes) => window.__steam!.send(bytes), bytesOf(report))
    await frames(this.page)
  }
}
