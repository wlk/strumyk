import { smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import { bird, type BirdSection, type FoldedPattern, type Pattern } from './birdFrame'
import { band, choose, mix, shade } from './coat'
import type { Body, Colour, Paint } from './shells'

interface Songbird {
  /** Length of the body without tail and beak, metres. All the rest is in parts of it. */
  readonly size: number
  readonly plump?: number
  readonly head?: number
  readonly beak: { readonly length: number; readonly thick: number; readonly hook?: number; readonly paint: Paint }
  readonly tail: { readonly length: number; readonly wide: number; readonly fork?: number }
  readonly legs?: number
  readonly wing: readonly [length: number, chord: number]
  /** Gets places in parts of the size, with y = 0 in the middle of the body. */
  readonly paint: Paint
  readonly wings: Pattern
  readonly folded?: FoldedPattern
  readonly tails: Pattern
  readonly feet: Colour
}

/** [x, y, half width, half height above and below] */
const BODY: readonly BirdSection[] = [
  [-0.53, 0.035, 0.028, 0.022, 0.026], [-0.48, 0.03, 0.066, 0.052, 0.062], [-0.38, 0.012, 0.118, 0.096, 0.118], [-0.24, -0.01, 0.168, 0.145, 0.175], [-0.08, -0.018, 0.202, 0.182, 0.214], [0.08, 0, 0.202, 0.192, 0.204], [0.2, 0.048, 0.18, 0.18, 0.186],
]
const HEAD: readonly BirdSection[] = [
  [0.29, 0.104, 0.153, 0.153, 0.164], [0.37, 0.148, 0.141, 0.14, 0.15], [0.44, 0.17, 0.134, 0.129, 0.138], [0.502, 0.17, 0.11, 0.104, 0.114], [0.543, 0.163, 0.076, 0.07, 0.078], [0.566, 0.158, 0.042, 0.038, 0.042],
]

const songbird = ({ size: s, plump: p = 1, head: h = 1, beak, tail, legs = 0.32, wing, paint, wings, folded, tails, feet }: Songbird): Body => {
  const part = (k: number) => ([x, y, wide, high, low]: BirdSection): BirdSection => [x * s, (y + legs) * s, wide * k * s, high * k * s, low * k * s]
  const inParts = (own: Paint): Paint => ({ x, y, z }, out) => own({ x: x / s, y: y / s - legs, z: z / s }, out)
  return bird({
    spine: [...BODY.map(part(p)), ...HEAD.map(part(h))], paint: inParts(paint),
    joints: { body: [-0.02 * s, legs * s], neck: [0.2 * s, (legs + 0.06) * s], head: [0.3 * s, (legs + 0.12) * s] },
    beak: { from: [0.545 * s, (legs + 0.16) * s], to: [(0.565 + beak.length) * s, (legs + 0.146) * s], root: [beak.thick * s, beak.thick * 0.82 * s], tip: [beak.thick * 0.12 * s, beak.thick * 0.1 * s], hook: (beak.hook ?? 0) * s, paint: inParts(beak.paint) },
    eye: { at: [0.482 * s, (legs + 0.196) * s, 0.107 * h * s], radius: 0.0255 * s },
    wing: { root: [0.16 * s, (legs + 0.1) * s, 0.13 * p * s], length: wing[0] * s, chord: wing[1] * s, wrist: 0.12 * s, fingers: 0, pattern: wings },
    folded: { from: [0.21 * s, (legs + 0.035) * s, 0.165 * p * s], to: [-0.6 * s, (legs + 0.045) * s, 0.035 * s], high: 0.135 * s, ...(folded && { pattern: folded }) },
    tail: { from: [-0.42 * s, (legs + 0.02) * s, 0], length: tail.length * s, narrow: 0.055 * s, wide: tail.wide * s, pattern: tails, fork: tail.fork ?? 0 },
    legs: { at: [0.03 * s, 0, 0.075 * s], radius: 0.0125 * s, colour: feet },
  })
}

const BLACK: Colour = [0.014, 0.014, 0.018, 0.3]
const WHITE: Colour = [0.74, 0.73, 0.7]
const DARK_FEET: Colour = [0.055, 0.05, 0.055, 0.3]
const DARK_BEAK: Paint = () => [0.028, 0.026, 0.028, 0.5]
/** Uneven edge of a patch of feathers. */
const ragged = (x: number, y: number, z: number, much = 0.012): number => much * noise2(x * 34 + z * 21, y * 34)

export const greatTit = (): Body => {
  const [yellow, green, slate]: readonly Colour[] = [[0.62, 0.5, 0.07], [0.17, 0.2, 0.075], [0.15, 0.2, 0.26]]
  return songbird({
    size: 0.09, head: 1.02, beak: { length: 0.1, thick: 0.034, paint: DARK_BEAK }, tail: { length: 0.68, wide: 0.1, fork: 0.4 }, wing: [1.02, 0.5], feet: [0.17, 0.19, 0.24, 0.3],
    paint: ({ x, y, z }, out) => {
      const [side, r] = [Math.abs(z), ragged(x, y, z)]
      const cheek = band(0.315, 0.485, 0.008, x + r) * band(0.045, 0.165, 0.008, y + r - Math.max(0, 0.36 - x) * 0.35) * smoothstep(0.045, 0.06, side)
      if (x > 0.33 || (x > 0.24 && y > 0.12)) return mix(BLACK, WHITE, Math.max(cheek, band(0.24, 0.29, 0.01, x) * smoothstep(0.05, 0.02, side) * 0.6))
      const stripe = smoothstep(0.052, 0.036, side + r) * smoothstep(-0.3, -0.6, out.y + Math.max(0, x - 0.15) * -2) * smoothstep(-0.44, -0.38, x)
      return mix(mix(yellow!, green!, smoothstep(0.03, 0.08, y + r)), BLACK, Math.max(stripe, band(0.2, 0.33, 0.015, x) * smoothstep(0.02, -0.03, y)))
    },
    wings: (out, back) => (out > 0.18 && out < 0.5 && back > 0.34 && back < 0.44 ? WHITE : mix(slate!, [0.09, 0.1, 0.12], smoothstep(0.35, 0.8, back))),
    tails: (_, side) => (side > 0.85 ? WHITE : shade(slate!, 0.75)),
  })
}

/** Smaller than the great tit: blue cap in a white frame, a dark line through the eye. */
export const blueTit = (): Body => {
  const [yellow, green, blue]: readonly Colour[] = [[0.6, 0.52, 0.13], [0.2, 0.25, 0.12], [0.085, 0.2, 0.42, 0.1]]
  return songbird({
    size: 0.076, plump: 1.06, head: 1.1, beak: { length: 0.075, thick: 0.034, paint: DARK_BEAK }, tail: { length: 0.62, wide: 0.1, fork: 0.4 }, wing: [1, 0.5], feet: [0.17, 0.2, 0.26, 0.3],
    paint: ({ x, y, z }, out) => {
      const [side, r] = [Math.abs(z), ragged(x, y, z, 0.006)]
      if (x > 0.27) {
        const line = band(0.185, 0.212, 0.005, y + r) * smoothstep(0.03, 0.05, side)
        const collar = Math.max(smoothstep(0.315, 0.3, x) * smoothstep(0.02, 0.05, y), smoothstep(0.075, 0.05, y + r) * smoothstep(0.4, 0.44, x))
        return mix(mix(WHITE, blue!, smoothstep(0.248, 0.262, y + r) * smoothstep(0.52, 0.49, x)), [0.03, 0.05, 0.11], Math.max(line, collar))
      }
      const stripe = smoothstep(0.022, 0.01, side + r) * smoothstep(-0.4, -0.7, out.y) * band(-0.25, 0.1, 0.05, x) * 0.7
      return mix(mix(yellow!, green!, smoothstep(0.05, 0.1, y + r)), BLACK, stripe)
    },
    wings: (out, back) => (out > 0.18 && out < 0.5 && back > 0.34 && back < 0.42 ? WHITE : shade(blue!, 1 - back * 0.5)), tails: () => shade(blue!, 0.85),
  })
}

const bullfinchIn = (red: Colour, grey: Colour): Body => {
  return songbird({
    size: 0.108, plump: 1.16, head: 1.08, beak: { length: 0.075, thick: 0.058, hook: 0.012, paint: DARK_BEAK }, tail: { length: 0.56, wide: 0.1, fork: 0.5 }, wing: [1.02, 0.46], feet: DARK_FEET,
    paint: ({ x, y, z }, out) => {
      const r = ragged(x, y, z)
      const cap = Math.max(smoothstep(0.196, 0.212, y + r - Math.max(0, x - 0.47) * 1.1) * smoothstep(0.29, 0.33, x), smoothstep(0.518, 0.535, x))
      const rump = smoothstep(-0.3, -0.36, x + r)
      return mix(mix(mix(red, grey, smoothstep(0.09, 0.14, y + r - Math.max(0, x - 0.2) * 0.35 + out.y * 0.03)), WHITE, rump), BLACK, cap)
    },
    wings: (out, back) => (back > 0.3 && back < 0.43 && out < 0.6 ? [0.5, 0.5, 0.5] : back <= 0.3 && out < 0.35 ? grey : BLACK),
    tails: () => BLACK,
  })
}

export const bullfinch = (): Body => bullfinchIn([0.56, 0.12, 0.075], [0.27, 0.285, 0.315])
export const bullfinchHen = (): Body => bullfinchIn([0.31, 0.225, 0.18], [0.23, 0.22, 0.21])

export const blackbird = (): Body => songbird({
  size: 0.152, beak: { length: 0.155, thick: 0.034, paint: () => [0.72, 0.33, 0.025, 0.45] }, tail: { length: 0.78, wide: 0.13 }, wing: [1.12, 0.5], legs: 0.37, feet: [0.11, 0.065, 0.04, 0.3],
  // A yellow ring around the eye.
  paint: ({ x, y, z }) => mix([0.017, 0.016, 0.017, 0.22], [0.7, 0.34, 0.03], band(0.024, 0.031, 0.003, Math.hypot(x - 0.482, y - 0.196)) * smoothstep(0.07, 0.09, Math.abs(z))),
  wings: (_, back) => shade([0.022, 0.02, 0.019, 0.2], 1 + back * 0.5), tails: () => [0.016, 0.015, 0.016, 0.22],
})

/** Dark brown with a mottled breast. */
export const blackbirdHen = (): Body => {
  const [brown, pale]: readonly Colour[] = [[0.075, 0.048, 0.03], [0.21, 0.135, 0.08]]
  return songbird({
    size: 0.15, beak: { length: 0.15, thick: 0.034, paint: () => [0.24, 0.14, 0.05, 0.35] }, tail: { length: 0.78, wide: 0.13 }, wing: [1.12, 0.5], legs: 0.37, feet: [0.12, 0.07, 0.045, 0.3],
    paint: ({ x, y, z }, out) => mix(brown!, pale!, smoothstep(0.2, -0.5, out.y + Math.max(0, x - 0.3) * -1.5) * (0.35 + 0.65 * smoothstep(-0.1, 0.25, noise2(x * 26, (y + Math.abs(z)) * 34)))),
    wings: (_, back) => shade(brown!, 1.05 - back * 0.3), tails: () => shade(brown!, 0.75),
  })
}

export const jay = (): Body => {
  const [pink, blue]: readonly Colour[] = [[0.335, 0.215, 0.175], [0.09, 0.27, 0.62, 0.15]]
  return songbird({
    size: 0.205, beak: { length: 0.13, thick: 0.046, hook: 0.01, paint: DARK_BEAK }, tail: { length: 0.74, wide: 0.13 }, wing: [1.22, 0.6], legs: 0.34, head: 1.05, feet: [0.2, 0.13, 0.09, 0.2],
    paint: ({ x, y, z }, out) => {
      const [side, r] = [Math.abs(z), ragged(x, y, z)]
      const moustache = band(0.43, 0.535, 0.01, x - (0.1 - y) * 0.3) * band(0.035, 0.125, 0.008, y + r) * smoothstep(0.045, 0.06, side)
      const crown = smoothstep(0.235, 0.255, y + r) * smoothstep(0.35, 0.4, x)
      const throat = smoothstep(0.075, 0.045, y + r) * smoothstep(0.35, 0.39, x)
      const rump = smoothstep(-0.33, -0.39, x + r)
      const plain = mix(pink!, [0.3, 0.215, 0.2], smoothstep(-0.1, 0.8, out.y) * 0.7)
      return mix(mix(mix(plain, WHITE, Math.max(rump, throat)), Math.sin(z * 210) > 0.1 ? BLACK : [0.62, 0.58, 0.54], crown), BLACK, moustache)
    },
    wings: (out, back) => {
      if (back < 0.24 && out > 0.22 && out < 0.62) return Math.sin(out * 150) > 0.45 ? [0.03, 0.05, 0.12] : mix(blue!, WHITE, 0.25 * Math.max(0, Math.sin(out * 150 + 2)))
      if (back > 0.5 && back < 0.86 && out > 0.14 && out < 0.42) return WHITE
      return back < 0.4 && out < 0.3 ? shade(pink!, 0.85) : BLACK
    },
    // Pink shoulder, the famous blue patch on its lower edge, a white field, black tips.
    folded: (t, v) => choose(
      [t > 0.2 && t < 0.46 && v < 0.42 - (t - 0.2) * 0.6, Math.sin(t * 190) > 0.5 ? [0.03, 0.05, 0.12] : mix(blue!, WHITE, 0.2 * Math.max(0, Math.sin(t * 190 + 2)))],
      [t < 0.27, shade(pink!, 0.88)], [t > 0.42 && t < 0.64 && v < 0.5, WHITE], [true, BLACK],
    ),
    tails: () => BLACK,
  })
}

/** Only the male has the red patch on its neck. */
const woodpeckerIn = (isMale: boolean): Body => {
  const red: Colour = [0.55, 0.035, 0.03]
  return songbird({
    size: 0.142, head: 1.04, beak: { length: 0.2, thick: 0.036, paint: () => [0.05, 0.05, 0.056, 0.4] }, tail: { length: 0.55, wide: 0.085, fork: -0.6 }, wing: [1.18, 0.56], legs: 0.24, feet: DARK_FEET,
    paint: ({ x, y, z }) => {
      const [side, r] = [Math.abs(z), ragged(x, y, z, 0.008)]
      const nape = isMale && x > 0.285 && x < 0.385 && y + r > 0.205
      const strap = x > 0.26 && x < 0.52 && y + r > 0.03 + Math.max(0, 0.36 - x) * 0.4 && y + r < 0.075 + Math.max(0, 0.36 - x) * 0.4 && side > 0.05
      return choose([nape, red], [x + r < -0.24 && y < 0.05, red], [x > 0.385 && y + r > 0.235, BLACK], [strap || (!isMale && x > 0.285 && y + r > 0.205), BLACK], [x > 0.29, WHITE], [y + r > 0.085, BLACK], [true, [0.56, 0.49, 0.38]])
    },
    wings: (out, back) => (out < 0.26 && back > 0.1 && back < 0.66 ? WHITE : out > 0.42 && Math.sin(out * 62) > 0.62 && back > 0.15 ? WHITE : BLACK),
    tails: (along, side) => (side > 0.6 && Math.sin(along * 26) > 0 ? WHITE : BLACK),
  })
}

export const woodpecker = (): Body => woodpeckerIn(true)
export const woodpeckerHen = (): Body => woodpeckerIn(false)

export const kingfisher = (): Body => {
  const [blue, orange, shine]: readonly Colour[] = [[0.015, 0.2, 0.32, 0.45], [0.52, 0.18, 0.04], [0.03, 0.45, 0.62, 0.6]]
  return songbird({
    size: 0.118, plump: 1.02, head: 1.2, beak: { length: 0.36, thick: 0.04, paint: DARK_BEAK }, tail: { length: 0.28, wide: 0.08 }, wing: [0.98, 0.46], legs: 0.16, feet: [0.55, 0.11, 0.05, 0.3],
    paint: ({ x, y, z }) => {
      const [side, r] = [Math.abs(z), ragged(x, y, z)]
      const spots = noise2(x * 60, z * 60) > 0.2 ? shine! : blue!
      return choose(
        [x > 0.28 && y + r < 0.055, WHITE], [x > 0.235 && x < 0.325 && y + r > 0.05 && y + r < 0.18 && side > 0.07, WHITE], [x > 0.325 && y + r > 0.12 && y + r < 0.21 && side > 0.07, orange!],
        [y + r > 0.13 || (y + r > 0.05 && x < 0.2), mix(x > 0.28 ? spots : blue!, shine!, smoothstep(0.08, 0.02, side))], [true, orange!],
      )
    },
    wings: (_, back) => shade(blue!, 0.9 - back * 0.45), tails: () => blue!,
  })
}
