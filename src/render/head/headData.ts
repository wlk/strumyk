/**
 * What nobody could tell from the place of a corner: how far it goes along with the lid that closes the eye, how far it is
 * outside of the edge of the lids and inside of the lips (128 is the line itself, 0.1 mm each), how much of the sky it sees, and
 * whether it is on an ear.
 */
export const MARKS = ['lid', 'edge', 'lip', 'light', 'ear'] as const
export type Mark = (typeof MARKS)[number]

/**
 * Heads of people who do not exist. All have the same mesh: a corner on the lip of one is on the lip of everybody.
 * Places are seen from the point between the eyes: metres, x to the right, y up, -z ahead.
 */
export interface Heads {
  /** Four corners for each face, counter-clockwise from outside. */
  readonly quads: Uint16Array
  /** 0..255 for each corner. */
  readonly marks: Readonly<Record<Mark, Uint8Array>>
  /** The head that all have in common, the same on both sides: hat, hood and scarf are made for it. */
  readonly common: Float32Array
  /** One for each of `FACES`. */
  readonly people: readonly Float32Array[]
}

/** Metres for each step of the numbers in the file. */
const STEP = 2e-5
const HEADER = 16

const unpacked = async (file: ArrayBuffer): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())

/** Numbers of 16 bits, of which first all the lower bytes were written and then all the upper ones. */
const numbersOf = (bytes: Uint8Array): Int16Array => {
  const count = bytes.length / 2
  return Int16Array.from({ length: count }, (_, n) => bytes[n]! | (bytes[count + n]! << 8))
}

/** Reads what `tools/build_heads.py` has written. */
export const readHeads = async (file: ArrayBuffer): Promise<Heads> => {
  const data = await unpacked(file)
  const [corners, faces, marks, people] = new Uint32Array(data.slice(0, HEADER).buffer) as unknown as [number, number, number, number]
  const places = corners * 6
  if (marks !== MARKS.length || data.length !== HEADER + faces * 8 + marks * corners + (1 + people) * places) throw new Error('The file with the heads is damaged')
  const from = HEADER + faces * 8 + marks * corners
  const steps = Array.from({ length: 1 + people }, (_, n) => numbersOf(data.subarray(from + n * places, from + (n + 1) * places)))
  const common = steps[0]!
  // In the file all x come first, then all y, then all z.
  const placed = (at: (n: number) => number): Float32Array => Float32Array.from({ length: corners * 3 }, (_, i) => at((i % 3) * corners + Math.floor(i / 3)) * STEP)
  let corner = 0
  const quads = Uint16Array.from(numbersOf(data.subarray(HEADER, HEADER + faces * 8)), (step) => (corner += step))
  if (quads.some((of) => of >= corners)) throw new Error('A face of a head has a corner that is not there')
  return {
    quads,
    marks: Object.fromEntries(MARKS.map((mark, n) => [mark, data.slice(HEADER + faces * 8 + n * corners, HEADER + faces * 8 + (n + 1) * corners)])) as Record<Mark, Uint8Array>,
    common: placed((n) => common[n]!),
    people: steps.slice(1).map((off) => placed((n) => common[n]! + off[n]!)),
  }
}

export const loadHeads = async (): Promise<Heads> => {
  const response = await fetch(`${import.meta.env.BASE_URL}heads.bin`)
  if (!response.ok) throw new Error(`The heads of the walkers could not be loaded (${response.status})`)
  return readHeads(await response.arrayBuffer())
}
