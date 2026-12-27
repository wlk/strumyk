import { describe, expect, it, vi } from 'vitest'
import { SteamLink, type Hid, type HidDevice, type SteamState } from '../src/ui/steamLink'
import { CONNECTED, DISCONNECTED, steamState } from './steamReports'

const FRAME = 1 / 60
const RECEIVER = 0x1142
const CABLE = 0x1102
const [CLEAR_KEYS, DEFAULT_KEYS, ASK_RADIO] = [0x81, 0x85, 0xb4]
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60))

class FakeDevice implements HidDevice {
  readonly vendorId = 0x28de
  opened = false
  /** First byte of every report that arrived. */
  readonly got: number[] = []
  /** The radio is busy: so many reports fail before one gets through. */
  busy = 0
  locked = false
  private listener: ((event: { readonly data: DataView }) => void) | null = null
  constructor(readonly productId = RECEIVER, readonly collections: HidDevice['collections'] = [{ usagePage: 0xff00 }]) {}
  async open(): Promise<void> {
    if (this.locked) throw new Error('Failed to open the device.')
    this.opened = true
  }
  async sendFeatureReport(id: number, data: Uint8Array<ArrayBuffer>): Promise<void> {
    expect([id, data.length]).toEqual([0, 64])
    if (this.busy > 0) { this.busy--; throw new Error('Failed to write the feature report.') }
    this.got.push(data[0]!)
  }
  addEventListener(_: 'inputreport', listener: (event: { readonly data: DataView }) => void): void { this.listener = listener }
  send(data: DataView): void { this.listener?.({ data }) }
}

const setUp = (allowed: readonly FakeDevice[], offered: readonly FakeDevice[] = []) => {
  const listeners = new Map<string, (event: { readonly device: HidDevice }) => void>()
  const hid: Hid = { getDevices: async () => allowed, requestDevice: async () => offered, addEventListener: (type, listener) => { listeners.set(type, listener) } }
  const states: SteamState[] = []
  const link = new SteamLink(hid, (state) => states.push(state))
  link.hold(true)
  return { link, states, plug: (type: 'connect' | 'disconnect', device: FakeDevice) => listeners.get(type)?.({ device }) }
}

describe('the connection to a Steam Controller', () => {
  it('asks the receiver whether a controller is on, and switches its mouse and keys off', async () => {
    const device = new FakeDevice()
    const { link, states } = setUp([device])
    await link.start()
    await settle()
    expect(device.got).toEqual([ASK_RADIO])
    expect(link.state).toBe('asleep')
    expect(link.read(FRAME)).toEqual([])
    device.send(CONNECTED)
    await settle()
    expect(device.got).toContain(CLEAR_KEYS)
    expect(states.at(-1)).toBe('ready')
    device.send(steamState({ down: ['a'] }))
    expect(link.read(FRAME)[0]!.pressed.has('a')).toBe(true)
  })

  it('is asked for once and found again on the next visit', async () => {
    const device = new FakeDevice()
    const { link } = setUp([], [device])
    await link.start()
    expect(link.state).toBe('none')
    await link.ask()
    device.send(CONNECTED)
    expect(link.state).toBe('ready')
  })

  it('stays as it was when nothing is chosen', async () => {
    const { link } = setUp([])
    await link.start()
    await link.ask()
    expect(link.state).toBe('none')
  })

  it('tries again while the radio is busy', async () => {
    const device = new FakeDevice()
    const { link } = setUp([device])
    device.busy = 5
    await link.start()
    await settle()
    expect(device.got).toEqual([ASK_RADIO])
    device.send(CONNECTED)
    expect(link.state).toBe('ready')
  })

  it('gives mouse and keys back when the page loses the focus, and takes them again', async () => {
    const device = new FakeDevice()
    const { link } = setUp([device])
    await link.start()
    device.send(CONNECTED)
    device.send(steamState({ down: ['a'] }))
    await settle()
    device.got.length = 0
    link.hold(false)
    await settle()
    expect(device.got).toContain(DEFAULT_KEYS)
    expect(device.got).not.toContain(CLEAR_KEYS)
    expect(link.read(FRAME)).toEqual([])
    link.hold(true)
    await settle()
    expect(device.got.lastIndexOf(CLEAR_KEYS)).toBeGreaterThan(device.got.lastIndexOf(DEFAULT_KEYS))
  })

  it('does not repeat an order that is out of date', async () => {
    const device = new FakeDevice()
    const { link } = setUp([device])
    await link.start()
    await settle()
    device.busy = 4
    device.send(CONNECTED)
    link.hold(false)
    await settle()
    expect(device.got).not.toContain(CLEAR_KEYS)
    expect(device.got).toContain(DEFAULT_KEYS)
  })

  it('switches mouse and keys off again when the controller was off for a while', async () => {
    const device = new FakeDevice()
    const { link } = setUp([device])
    await link.start()
    device.send(CONNECTED)
    device.send(DISCONNECTED)
    expect(link.state).toBe('asleep')
    expect(link.read(FRAME)).toEqual([])
    await settle()
    device.got.length = 0
    // The news that it is back can get lost: its first report says the same.
    device.send(steamState({}))
    await settle()
    expect(link.state).toBe('ready')
    expect(device.got).toContain(CLEAR_KEYS)
  })

  it('is told again when it comes back without having said goodbye', async () => {
    const device = new FakeDevice()
    const { link } = setUp([device])
    await link.start()
    device.send(CONNECTED)
    await settle()
    device.got.length = 0
    device.send(CONNECTED)
    await settle()
    expect(device.got).toContain(CLEAR_KEYS)
  })

  it('blames nobody when the receiver is pulled out while it is being opened', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const outcome of ['opens', 'fails'] as const) {
      const device = new FakeDevice(CABLE)
      let finish = (): void => undefined
      device.open = () => new Promise((resolve, reject) => { finish = () => (outcome === 'opens' ? resolve() : reject(new Error('gone'))) })
      const { link, plug } = setUp([device])
      const started = link.start()
      await settle()
      plug('disconnect', device)
      finish()
      await started
      await settle()
      expect(link.state, outcome).toBe('none')
      expect(device.got, outcome).toEqual([])
    }
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('needs no receiver with a cable', async () => {
    const device = new FakeDevice(CABLE)
    const { link } = setUp([device])
    await link.start()
    await settle()
    expect(link.state).toBe('ready')
    expect(device.got).toContain(CLEAR_KEYS)
  })

  it('notices when the receiver is pulled out and put back', async () => {
    const device = new FakeDevice()
    const { link, plug } = setUp([device])
    await link.start()
    device.send(CONNECTED)
    plug('disconnect', device)
    expect(link.state).toBe('none')
    expect(link.read(FRAME)).toEqual([])
    const again = new FakeDevice()
    plug('connect', again)
    await settle()
    again.send(CONNECTED)
    expect(link.state).toBe('ready')
  })

  it('leaves other devices alone', async () => {
    const [mouse, stranger] = [new FakeDevice(RECEIVER, [{ usagePage: 1 }]), new FakeDevice(0x1234)]
    const { link, plug } = setUp([mouse, stranger])
    await link.start()
    plug('connect', stranger)
    await settle()
    expect([mouse.opened, stranger.opened]).toEqual([false, false])
    expect(link.state).toBe('none')
  })

  it('says so when another program does not let it in', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const device = new FakeDevice()
    device.locked = true
    const { link } = setUp([device])
    await link.start()
    expect(link.state).toBe('failed')
    expect(warn).toHaveBeenCalled()
    // Whoever closes that program can try again.
    device.locked = false
    await link.start()
    device.send(CONNECTED)
    expect(link.state).toBe('ready')
    warn.mockRestore()
  })
})
