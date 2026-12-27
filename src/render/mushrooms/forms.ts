import type { Rgb } from '../../config/environment'
import { add, cross, lerp, normalize, scale, smoothstep, sub, vec3, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import { bend, frameAt, inFrame, mix, PART, type Frame, type Sheet } from './sheets'

const UP = vec3(0, 1, 0)
/** The same all around. */
const even = <T>(value: T) => (): T => value

/** The shape of a cap. Heights are in radii of the cap, above the end of the stem; `r` is the way from the middle to the edge, 0..1. */
export interface CapForm {
  readonly radius: number
  readonly top: (r: number) => number
  readonly under: (r: number) => number
  /** Where the underside meets the stem, in radii. */
  readonly inner: number
  /** How much the edge is lobed and goes up and down. */
  readonly wave: number
  /** How far it reaches in each direction, for those that grow out sideways. */
  readonly reach?: (turn: number) => number
  readonly rows?: readonly [top: number, under: number]
  /** Share of the light that reaches the upper side: less at the bottom of a bowl. */
  readonly light?: (r: number) => number
  readonly sides: number
}

export interface CapColours {
  readonly middle: Rgb
  readonly body: Rgb
  readonly edge: Rgb
  readonly under: Rgb
}

/** Slow ups and downs around the edge, different for each mushroom. -1..1 */
const lobes = (random: Random): ((turn: number) => number) => {
  const waves = [2, 3, 5].map((times) => ({ times, phase: random() * Math.PI * 2, high: between(random, 0.2, 1) / Math.sqrt(times) }))
  const total = waves.reduce((sum, { high }) => sum + high, 0)
  return (turn) => waves.reduce((sum, { times, phase, high }) => sum + Math.sin(turn * Math.PI * 2 * times + phase) * high, 0) / total
}

/** Upper and lower side of a cap. More rows near the edge, where it is bent most. */
export const capSheets = (frame: Frame, form: CapForm, { middle, body, edge, under }: CapColours, random: Random): readonly Sheet[] => {
  const { radius, inner, wave, reach = () => 1, rows: [topRows, underRows] = [8, 4], light = () => 1, sides } = form
  const [wide, high] = [lobes(random), lobes(random)]
  const ringAt = (r: number, y: number) => (turn: number): Vec3 =>
    inFrame(frame, turn, radius * r * reach(turn) * (1 + wave * wide(turn) * r), radius * (y + wave * high(turn) * r * r))
  const spotOf = (r: number, turn: number): readonly [number, number] => [Math.cos(turn * Math.PI * 2) * r, Math.sin(turn * Math.PI * 2) * r]
  const outOf = (row: number): number => Math.sin(row * Math.PI / 2)
  const inOf = (row: number): number => lerp(1, inner, row)
  return [
    {
      part: PART.top, rows: topRows, sides,
      at: (row) => ringAt(outOf(row), form.top(outOf(row))),
      colour: (row) => even(mix(mix(middle, body, smoothstep(0.05, 0.55, outOf(row))), edge, smoothstep(0.6, 1, outOf(row)))),
      spot: (row, turn) => spotOf(outOf(row), turn), light: (row) => even(light(outOf(row))),
    },
    {
      part: PART.under, rows: underRows, sides,
      at: (row) => ringAt(inOf(row), form.under(inOf(row))),
      colour: () => even(under),
      spot: (row, turn) => spotOf(inOf(row), turn), light: (row) => even(lerp(0.8, 0.42, row)),
    },
  ]
}

/** An ordinary cap: a dome over its edge, with a dip or a hump in the middle. */
export const dome = ({ edge, crown, round = 2.2, full = 0.6, dip = 0 }: { readonly edge: number; readonly crown: number; readonly round?: number; readonly full?: number; readonly dip?: number }) =>
  (r: number): number => edge + (crown - edge) * (1 - r ** round) ** full - dip * (1 - smoothstep(0, 0.6, r))

/** Gills from the edge to the stem; they can run down on it. */
export const gills = (edge: number, inner: number, runs = 0, curve = 1.4) =>
  (r: number): number => -runs + (edge + runs) * Math.max(0, (r - inner) / (1 - inner)) ** curve

export interface StemForm {
  readonly height: number
  /** This much of it is hidden in the ground. */
  readonly root: number
  /** Radius along the stem, from the ground (0) to the cap (1). */
  readonly radius: (t: number) => number
  readonly sides: number
  readonly rows?: number
}
export interface StemColours { readonly foot: Rgb; readonly tip: Rgb; /** Where one goes over into the other, 0..1. */ readonly turns?: readonly [number, number] }

/** A stem that leaves the ground along `out` and then turns up, as they all do. Returns where the cap sits. */
export const stemSheet = (out: Vec3, { height, root, radius, sides, rows = 6 }: StemForm, { foot, tip, turns = [0.1, 0.9] }: StemColours, random: Random): { readonly sheet: Sheet; readonly cap: Frame; readonly along: (t: number) => Frame } => {
  const crooked = vec3(between(random, -0.06, 0.06), 0, between(random, -0.06, 0.06))
  const middle = scale(out, height * 0.5)
  const end = add(middle, scale(normalize(add(add(scale(out, 0.35), UP), crooked)), height * 0.5))
  const line = bend(vec3(0, 0, 0), middle, end)
  // The stem bends in one plane. Rings that are measured from the direction across it are never turned against each other.
  const across = normalize(cross(out, sub(end, middle)))
  const along = (t: number): Frame => frameAt(line.at(t), line.toward(t), across)
  const below = scale(out, -root)
  const sheet: Sheet = {
    part: PART.stem, rows: rows + 1, sides,
    // The first row is in the ground.
    at: (row) => {
      const t = Math.max(0, (row * (rows + 1) - 1) / rows)
      const frame = along(t)
      const ring = row === 0 ? { ...frame, origin: below } : frame
      // The rows run upward, those of a cap downward: only the other way around does the skin look outward.
      return (turn) => inFrame(ring, -turn, radius(t), 0)
    },
    colour: (row) => even(mix(foot, tip, smoothstep(turns[0], turns[1], (row * (rows + 1) - 1) / rows))),
    spot: (row, turn) => [Math.cos(turn * Math.PI * 2), row],
    light: (row) => even(lerp(0.5, 1, smoothstep(0, 0.4, row)) * lerp(1, 0.55, smoothstep(0.6, 1, row))),
  }
  const top = line.toward(1)
  const tilt = normalize(add(top, vec3(between(random, -0.14, 0.14), 0, between(random, -0.14, 0.14))))
  return { sheet, cap: frameAt(line.at(1), tilt), along }
}

/** What is left of the veil: a frill that hangs around the stem. */
export const skirtSheet = (frame: Frame, radius: number, wide: number, drop: number, colour: Rgb, sides: number, random: Random): Sheet => {
  const frill = lobes(random)
  return {
    part: PART.stem, rows: 2, sides,
    at: (row) => (turn) => inFrame(frame, turn, lerp(radius, wide * (1 + 0.12 * frill(turn)), row ** 0.7), -drop * row * row * (1 + 0.35 * frill(turn))),
    colour: () => even(colour), spot: (row, turn) => [Math.cos(turn * Math.PI * 2), row * 0.3], light: () => even(0.8),
  }
}
