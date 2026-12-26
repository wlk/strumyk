import type { Blockage } from './blockage'

export const G = 9.81
/** Thinner films do not flow. */
export const FILM = 0.0008
const FROUDE_CAP = 1.35
/** Share of a face's own discharge in the smoothed one; the rest comes from its two neighbours. */
const THETA = 0.85
/** Friction that slows the water by less than this share is left out. */
const NOTABLE_FRICTION = 1e-4

const bits = new Float32Array(1)
const raw = new Int32Array(bits.buffer)
/** Cube root from the float's exponent plus two Newton steps: much faster than Math.cbrt, error below 0.1 %. */
export const cubeRoot = (x: number): number => {
  bits[0] = x
  raw[0] = raw[0]! / 3 + 709_921_077
  let y = bits[0]
  y = (2 * y + x / (y * y)) / 3
  return (2 * y + x / (y * y)) / 3
}

export interface WaterBody {
  readonly bed: Float32Array
  readonly depth: Float32Array
  readonly blockage: Blockage
  readonly cell: number
  readonly manning2: number
}

/** Faces in a row: where the first one, its two cells and the discharges before this step are found. */
export interface FaceRow {
  readonly count: number
  /** Discharges per metre, positive from cell a to cell b. Written from `at` on. */
  readonly q: Float32Array
  readonly at: number
  readonly a: number
  readonly b: number
  readonly old: Float32Array
  readonly oldAt: number
  /** The neighbours of each face in the direction of the flow. */
  readonly left: Float32Array
  readonly leftAt: number
  readonly right: Float32Array
  readonly rightAt: number
}

/**
 * New discharge across every face of a row: inertia, slope of the surface and friction. One loop without
 * calls that take or return fractions, because those cost several times as much as the arithmetic.
 */
export const updateFaces = ({ bed, depth, blockage, cell, manning2 }: WaterBody, row: FaceRow, dt: number): void => {
  const { count, q, at, a, b, old, oldAt, left, leftAt, right, rightAt } = row
  const { slotOf } = blockage
  const drag = G * dt * manning2
  for (let n = 0; n < count; n++) {
    const bedA = bed[a + n]!
    const bedB = bed[b + n]!
    const etaA = bedA + depth[a + n]!
    const etaB = bedB + depth[b + n]!
    const surface = etaA > etaB ? etaA : etaB
    let open = surface - (bedA > bedB ? bedA : bedB)
    if (open < FILM) { q[at + n] = 0; continue }
    const slotA = slotOf[a + n]!
    const slotB = slotOf[b + n]!
    if (slotA >= 0) open = Math.min(open, blockage.openHeight(slotA, surface - bedA))
    if (slotB >= 0) open = Math.min(open, blockage.openHeight(slotB, surface - bedB))
    if (open < FILM * 0.25) { q[at + n] = 0; continue }
    const before = old[oldAt + n]!
    const smooth = THETA * before + (1 - THETA) * 0.5 * (left[leftAt + n]! + right[rightAt + n]!)
    let next = smooth - (G * open * dt * (etaB - etaA)) / cell
    const slowed = drag * Math.abs(before)
    // Below one metre the cube is smaller than the power 7/3, so this test is on the safe side.
    if (open > 1 || slowed > NOTABLE_FRICTION * open * open * open) next /= 1 + slowed / (open * open * cubeRoot(open))
    const cap = open * FROUDE_CAP * Math.sqrt(G * open)
    q[at + n] = next > cap ? cap : next < -cap ? -cap : next
  }
}
