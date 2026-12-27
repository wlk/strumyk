/** Reports as a Steam Controller of 2015 sends them. The first bytes of the news are recorded from a real receiver. */
const report = (...bytes: readonly number[]): DataView => {
  const data = new Uint8Array(64)
  data.set(bytes)
  return new DataView(data.buffer)
}
export const CONNECTED = report(0x01, 0x00, 0x03, 0x01, 0x02, 0x08)
export const DISCONNECTED = report(0x01, 0x00, 0x03, 0x01, 0x01)
/** Sent now and then by a controller that nobody touches: the state of its battery. */
export const BATTERY = report(0x01, 0x00, 0x04, 0x0b)

export const BITS = {
  rightTriggerDown: 0, leftTriggerDown: 1, rb: 2, lb: 3, y: 4, b: 5, x: 6, a: 7, view: 12, steam: 13, menu: 14, leftGrip: 15, rightGrip: 16,
  leftPadClick: 17, rightPadClick: 18, leftPadTouch: 19, rightPadTouch: 20, stickClick: 22, stickAndPad: 23,
} as const

export interface Fingers {
  readonly down?: readonly (keyof typeof BITS)[]
  /** Triggers as the controller sends them: about 200 when fully pulled. */
  readonly leftTrigger?: number
  readonly rightTrigger?: number
  /** -32768..32767, y up. The stick, or the left pad while a finger is on it. */
  readonly left?: readonly [x: number, y: number]
  readonly right?: readonly [x: number, y: number]
}

let packet = 0
export const steamState = ({ down = [], leftTrigger = 0, rightTrigger = 0, left = [0, 0], right = [0, 0] }: Fingers): DataView => {
  const view = report(0x01, 0x00, 0x01, 0x3c)
  view.setUint32(4, ++packet, true)
  view.setUint32(8, down.reduce((bits, name) => bits + 2 ** BITS[name], 0), true)
  view.setUint8(11, leftTrigger)
  view.setUint8(12, rightTrigger)
  view.setInt16(16, left[0], true)
  view.setInt16(18, left[1], true)
  view.setInt16(20, right[0], true)
  view.setInt16(22, right[1], true)
  return view
}
