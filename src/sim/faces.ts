import type { Blockage } from './blockage'

export const G = 9.81
/** Thinner films do not flow. */
export const FILM = 0.0008
const FROUDE_CAP = 1.35
/** Share of a face's own discharge in the smoothed one; the rest comes from its two neighbours. */
const THETA = 0.85
/** Friction that slows the water by less than this share is left out. */
const NOTABLE_FRICTION = 1e-4
/** Water stirs as long as a discharge changes by more than this from one step to the next, m²/s. Slower waves are lower than a millimetre. */
const STIRRING = 4e-5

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
 * For faces along a column there is a quicker one below: whoever changes one of them changes both, a test compares them.
 * Returns whether the water stirs there. `steps`: so many have passed since the discharges were worked out the last time, `dt` is
 * the length of one. All of that time is made up for, with as much mixing, so that steady water is the same whatever its pace.
 */
export const updateFaces = ({ bed, depth, blockage, cell, manning2 }: WaterBody, row: FaceRow, dt: number, steps: number): boolean => {
  const { count, q, at, a, b, old, oldAt, left, leftAt, right, rightAt } = row
  const { slotOf } = blockage
  const time = dt * steps
  const drag = G * time * manning2
  const keep = 1 - (1 - THETA) * steps
  const calm = STIRRING * steps
  let stirs = false
  for (let n = 0; n < count; n++) {
    const before = old[oldAt + n]!
    const bedA = bed[a + n]!
    const bedB = bed[b + n]!
    const etaA = bedA + depth[a + n]!
    const etaB = bedB + depth[b + n]!
    const surface = etaA > etaB ? etaA : etaB
    let open = surface - (bedA > bedB ? bedA : bedB)
    if (open < FILM) {
      q[at + n] = 0
      stirs ||= Math.abs(before) > calm
      continue
    }
    const slotA = slotOf[a + n]!
    const slotB = slotOf[b + n]!
    if (slotA >= 0) open = Math.min(open, blockage.openHeight(slotA, surface - bedA))
    if (slotB >= 0) open = Math.min(open, blockage.openHeight(slotB, surface - bedB))
    if (open < FILM * 0.25) {
      q[at + n] = 0
      stirs ||= Math.abs(before) > calm
      continue
    }
    const smooth = keep * before + (1 - keep) * 0.5 * (left[leftAt + n]! + right[rightAt + n]!)
    let next = smooth - (G * open * time * (etaB - etaA)) / cell
    const slowed = drag * Math.abs(before)
    // Below one metre the cube is smaller than the power 7/3, so this test is on the safe side.
    if (open > 1 || slowed > NOTABLE_FRICTION * open * open * open) next /= 1 + slowed / (open * open * cubeRoot(open))
    const cap = open * FROUDE_CAP * Math.sqrt(G * open)
    const flow = next > cap ? cap : next < -cap ? -cap : next
    q[at + n] = flow
    stirs ||= Math.abs(flow - before) > calm
  }
  return stirs
}

/**
 * The same for the faces along a column, of which half of all faces are. What lies behind one face lies in front of the next one, so
 * it is read only once: that saves a fifth of the time. `b` is the cell behind the first face, and `old` holds the discharges
 * before this step, that of the first face at `oldAt`.
 */
export const updateFacesAlong = ({ bed, depth, blockage, cell, manning2 }: WaterBody, row: Pick<FaceRow, 'count' | 'q' | 'at' | 'b' | 'old' | 'oldAt'>, dt: number, steps: number): boolean => {
  const { count, q, at, b, old, oldAt } = row
  const { slotOf } = blockage
  const time = dt * steps
  const drag = G * time * manning2
  const keep = 1 - (1 - THETA) * steps
  const calm = STIRRING * steps
  let stirs = false
  let bedB = bed[b - 1]!
  let etaB = bedB + depth[b - 1]!
  let slotB = slotOf[b - 1]!
  let before = old[oldAt - 1]!
  let after = old[oldAt]!
  for (let n = 0; n < count; n++) {
    const bedA = bedB
    const etaA = etaB
    const slotA = slotB
    const left = before
    before = after
    after = old[oldAt + n + 1]!
    bedB = bed[b + n]!
    etaB = bedB + depth[b + n]!
    slotB = slotOf[b + n]!
    const surface = etaA > etaB ? etaA : etaB
    let open = surface - (bedA > bedB ? bedA : bedB)
    if (open < FILM) {
      q[at + n] = 0
      stirs ||= Math.abs(before) > calm
      continue
    }
    if (slotA >= 0) open = Math.min(open, blockage.openHeight(slotA, surface - bedA))
    if (slotB >= 0) open = Math.min(open, blockage.openHeight(slotB, surface - bedB))
    if (open < FILM * 0.25) {
      q[at + n] = 0
      stirs ||= Math.abs(before) > calm
      continue
    }
    const smooth = keep * before + (1 - keep) * 0.5 * (left + after)
    let next = smooth - (G * open * time * (etaB - etaA)) / cell
    const slowed = drag * Math.abs(before)
    if (open > 1 || slowed > NOTABLE_FRICTION * open * open * open) next /= 1 + slowed / (open * open * cubeRoot(open))
    const cap = open * FROUDE_CAP * Math.sqrt(G * open)
    const flow = next > cap ? cap : next < -cap ? -cap : next
    q[at + n] = flow
    stirs ||= Math.abs(flow - before) > calm
  }
  return stirs
}
