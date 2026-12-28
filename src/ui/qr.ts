import { encode } from 'uqr'

/** Light squares around the code: cameras need them to find it. */
const QUIET = 3
const COLOURS = { dark: '#1d1914', light: '#f4f1ea' } as const

/** The squares of a code for a text: true is dark. Addresses of rooms need about 40 squares each way, with a password about 50. */
export const codeFor = (text: string): readonly (readonly boolean[])[] => encode(text, { ecc: 'M', border: QUIET }).data

/** Draws the address of a room as a code that the camera of a phone can read. */
export const drawCode = (canvas: HTMLCanvasElement, text: string): void => {
  const squares = codeFor(text)
  const context = canvas.getContext('2d')
  if (!context) return
  // Whole pixels per square keep the edges sharp, on every screen.
  const each = Math.max(2, Math.floor((canvas.clientWidth * devicePixelRatio) / squares.length) || 4)
  canvas.width = canvas.height = each * squares.length
  context.fillStyle = COLOURS.light
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = COLOURS.dark
  squares.forEach((row, y) => row.forEach((dark, x) => { if (dark) context.fillRect(x * each, y * each, each, each) }))
}
