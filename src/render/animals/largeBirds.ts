import { clamp01, smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import { bird, type FoldedPattern, type Pattern } from './birdFrame'
import { band, choose, mix, shade } from './coat'
import { horn } from './quadruped'
import type { Body, Colour, Paint, Tube } from './shells'

const WHITE: Colour = [0.74, 0.73, 0.7]
const BLACK: Colour = [0.016, 0.016, 0.018, 0.3]

interface Duck { readonly paint: Paint; readonly wings: Pattern; readonly folded: FoldedPattern; readonly tails: Pattern; readonly bill: Paint; readonly feet: Colour; readonly extra?: readonly Tube[] }
/** Mallard: broad flat boat of a body, short neck, large round head, tail carried above the water. */
const duckOf = ({ paint, wings, folded, tails, bill, feet, extra = [] }: Duck): Body => bird({
  spine: [
    [-0.235, 0.137, 0.014, 0.01, 0.012], [-0.21, 0.13, 0.04, 0.024, 0.032], [-0.155, 0.115, 0.07, 0.043, 0.056], [-0.08, 0.102, 0.09, 0.058, 0.074], [0, 0.098, 0.096, 0.064, 0.078], [0.07, 0.102, 0.088, 0.064, 0.074], [0.12, 0.116, 0.069, 0.057, 0.064],
    [0.148, 0.142, 0.048, 0.047, 0.052], [0.16, 0.175, 0.035, 0.037, 0.04], [0.168, 0.205, 0.0325, 0.035, 0.037], [0.184, 0.23, 0.035, 0.0345, 0.038], [0.208, 0.238, 0.0355, 0.0325, 0.037], [0.231, 0.232, 0.029, 0.0265, 0.031], [0.246, 0.225, 0.019, 0.0175, 0.02], [0.253, 0.221, 0.009, 0.0085, 0.01],
  ],
  joints: { body: [-0.02, 0.1], neck: [0.13, 0.13], head: [0.176, 0.215] }, paint,
  beak: { from: [0.244, 0.2235], to: [0.305, 0.207], root: [0.0135, 0.0145], tip: [0.0035, 0.0125], paint: bill },
  eye: { at: [0.2235, 0.2455, 0.0305], radius: 0.0052 },
  wing: { root: [0.08, 0.135, 0.06], length: 0.4, chord: 0.15, wrist: 0.05, fingers: 0, pattern: wings },
  folded: { from: [0.095, 0.118, 0.075], to: [-0.205, 0.138, 0.018], high: 0.043, pattern: folded },
  tail: { from: [-0.19, 0.133, 0], length: 0.085, narrow: 0.03, wide: 0.045, pattern: tails, up: 0.016 },
  legs: { at: [-0.03, 0, 0.035], radius: 0.005, colour: feet, webbed: true }, extra,
})
const MIRROR: Colour = [0.045, 0.075, 0.34, 0.6]
const mallardWing = (coat: Colour): Pattern => (out, back) =>
  choose([out < 0.4 && back > 0.66 && back < 0.84, MIRROR], [out < 0.4 && back > 0.61 && back < 0.88, WHITE], [out > 0.5, shade(coat, 0.6)], [true, coat])

/** On the water only a corner of the mirror is to be seen. */
const mallardFolded = (coat: Colour, front: Colour): FoldedPattern => (t, v) =>
  choose([t > 0.6 && t < 0.76 && v < 0.15 && v > -0.4, MIRROR], [t > 0.57 && t < 0.79 && v < 0.2, WHITE], [t > 0.79, shade(coat, 0.45)], [true, mix(front, coat, smoothstep(0.1, 0.45, t + v * 0.15))])

export const drake = (): Body => {
  const [grey, breast, scapular]: readonly Colour[] = [[0.42, 0.405, 0.38], [0.1, 0.045, 0.028], [0.23, 0.18, 0.14]]
  const curl = horn([[-0.195, 0.15], [-0.222, 0.166], [-0.232, 0.183], [-0.22, 0.192], [-0.21, 0.186]], [0.009, 0.007, 0.0055, 0.004, 0.001], 'tail', () => BLACK)
  return duckOf({
    paint: ({ x, y, z }, out) => {
      // Green head with a violet shimmer, white collar, chestnut breast, finely waved flanks, black stern.
      if (y > 0.186) return mix([0.012, 0.1, 0.04, 0.7], [0.04, 0.03, 0.11, 0.7], clamp01(0.3 + noise2(x * 40, y * 40 + z * 30)) * 0.5)
      if (y > 0.176 && x > 0.13) return WHITE
      const waves = 0.92 + 0.1 * noise2(x * 90, (y + Math.abs(z)) * 260)
      const body = mix(shade(grey!, waves), scapular!, smoothstep(0.35, 0.8, out.y) * 0.8)
      return mix(mix(body, breast!, smoothstep(0.072, 0.088, x + 0.004 * noise2(y * 200, z * 200))), BLACK, smoothstep(-0.155, -0.17, x))
    },
    wings: (out, back) => (out < 0.35 && back < 0.35 ? grey! : mallardWing(scapular!)(out, back)), folded: mallardFolded(scapular!, grey!), tails: () => WHITE, bill: ({ x }) => (x > 0.299 ? BLACK : [0.5, 0.42, 0.06, 0.45]), feet: [0.6, 0.19, 0.03, 0.3], extra: [curl],
  })
}
export const duck = (): Body => {
  const [coat, dark]: readonly Colour[] = [[0.27, 0.185, 0.11], [0.055, 0.036, 0.025]]
  const mottled: Paint = ({ x, y, z }) => {
    const side = Math.abs(z)
    if (y > 0.19) {
      const stripe = Math.max(band(0.243, 0.25, 0.002, y) * smoothstep(0.02, 0.026, side), smoothstep(0.262, 0.267, y))
      return mix(shade(coat!, 0.95 + 0.3 * noise2(x * 160, y * 160)), dark!, stripe * 0.8)
    }
    // Every feather is dark with a pale edge.
    return mix(coat!, dark!, smoothstep(-0.12, 0.16, noise2(x * 75, (y + side) * 95) + 0.35 * noise2(x * 170, (y + side) * 170)) * 0.88)
  }
  return duckOf({ paint: mottled, wings: mallardWing(shade(coat!, 0.7)), folded: mallardFolded(shade(coat!, 0.6), coat!), tails: (along) => (Math.sin(along * 25) > 0 ? shade(coat!, 1.3) : dark!), bill: ({ x }) => (x < 0.285 ? [0.12, 0.075, 0.035, 0.4] : [0.42, 0.18, 0.04, 0.4]), feet: [0.55, 0.22, 0.05, 0.3] })
}

/** Crane in flight: neck and legs stretched, broad fingered wings. */
/** In its first year the crane is brownish, and its head has no pattern yet. */
const craneIn = (grey: Colour, isGrown: boolean): Body => {
  return bird({
    spine: [
      [-0.33, 0.81, 0.02, 0.02, 0.02], [-0.27, 0.8, 0.06, 0.05, 0.055], [-0.16, 0.785, 0.102, 0.088, 0.098], [-0.02, 0.78, 0.122, 0.105, 0.122], [0.1, 0.782, 0.115, 0.102, 0.112], [0.2, 0.792, 0.08, 0.076, 0.08], [0.27, 0.8, 0.045, 0.045, 0.048], [0.36, 0.802, 0.029, 0.03, 0.031],
      [0.5, 0.803, 0.0235, 0.0235, 0.0245], [0.64, 0.802, 0.0225, 0.0225, 0.024], [0.71, 0.803, 0.027, 0.027, 0.028], [0.75, 0.803, 0.028, 0.0275, 0.0275], [0.785, 0.8, 0.021, 0.02, 0.021], [0.805, 0.797, 0.012, 0.011, 0.012],
    ],
    joints: { body: [0, 0.78], neck: [0.24, 0.8], head: [0.7, 0.802] },
    paint: ({ x, y, z }) => {
      if (!isGrown) return mix(grey, [0.3, 0.19, 0.11], smoothstep(0.25, 0.6, x))
      const stripe = smoothstep(0.42, 0.5, x) * smoothstep(0.008, 0.014, Math.abs(z)) * smoothstep(0.796, 0.803, y)
      const crown = band(0.735, 0.775, 0.006, x) * smoothstep(0.822, 0.826, y)
      return mix(mix(mix(grey, [0.03, 0.03, 0.034], smoothstep(0.36, 0.44, x)), WHITE, stripe * (x < 0.77 ? 1 : 0)), [0.4, 0.05, 0.04], crown)
    },
    beak: { from: [0.795, 0.798], to: [0.905, 0.79], root: [0.012, 0.0085], tip: [0.0025, 0.002], paint: () => [0.2, 0.19, 0.14, 0.3] },
    eye: { at: [0.765, 0.81, 0.0235], radius: 0.0052 },
    wing: { root: [0.12, 0.85, 0.07], length: 1.06, chord: 0.36, wrist: 0.12, fingers: 6, pattern: (out, back) => mix(shade(grey, 1 - 0.15 * smoothstep(0.3, 0.6, back)), [0.026, 0.026, 0.03], Math.max(smoothstep(0.52, 0.6, out), smoothstep(0.7, 0.8, back))) },
    folded: { from: [0.14, 0.81, 0.11], to: [-0.36, 0.78, 0.04], high: 0.1 },
    tail: { from: [-0.26, 0.8, 0], length: 0.17, narrow: 0.06, wide: 0.1, pattern: (along) => mix(grey, [0.05, 0.05, 0.055], smoothstep(0.5, 0.7, along)) },
    legs: { at: [-0.04, 0, 0.05], radius: 0.0105, colour: [0.05, 0.05, 0.05, 0.2] },
  })
}

export const crane = (): Body => craneIn([0.32, 0.33, 0.35], true)
export const craneYoung = (): Body => craneIn([0.33, 0.29, 0.25], false)

export const goose = (): Body => {
  const coat: Colour = [0.17, 0.135, 0.105]
  return bird({
    spine: [
      [-0.32, 0.275, 0.02, 0.018, 0.02], [-0.27, 0.267, 0.058, 0.05, 0.055], [-0.17, 0.25, 0.1, 0.088, 0.098], [-0.04, 0.243, 0.126, 0.112, 0.124], [0.07, 0.247, 0.12, 0.112, 0.12], [0.17, 0.264, 0.088, 0.086, 0.09], [0.24, 0.284, 0.054, 0.056, 0.06], [0.32, 0.299, 0.037, 0.039, 0.041],
      [0.4, 0.306, 0.0325, 0.034, 0.036], [0.45, 0.31, 0.035, 0.036, 0.039], [0.485, 0.31, 0.0325, 0.0305, 0.035], [0.512, 0.305, 0.0235, 0.021, 0.026], [0.525, 0.302, 0.014, 0.013, 0.015],
    ],
    joints: { body: [0, 0.25], neck: [0.2, 0.27], head: [0.43, 0.307] },
    paint: ({ x, y, z }, out) => {
      // Pale bars across the flanks, white stern.
      const bars = 1 + 0.22 * Math.sin(x * 95 + 2 * noise2(y * 30, z * 30)) * smoothstep(0.2, 0.1, x)
      const body = mix(shade(coat, bars), shade(coat, 2), smoothstep(0.1, -0.7, out.y))
      return choose([x > 0.3, shade(coat, 0.6 + 0.15 * Math.sin((y + Math.abs(z)) * 420))], [x < -0.19 && y < 0.285, WHITE], [true, body])
    },
    beak: { from: [0.515, 0.303], to: [0.57, 0.291], root: [0.0165, 0.0135], tip: [0.004, 0.007], paint: ({ x }) => (x > 0.558 || x < 0.53 ? [0.04, 0.035, 0.03, 0.3] : [0.52, 0.2, 0.04, 0.35]) },
    eye: { at: [0.488, 0.319, 0.0275], radius: 0.0048 },
    wing: { root: [0.1, 0.31, 0.07], length: 0.74, chord: 0.26, wrist: 0.1, fingers: 3, pattern: (out, back) => shade(back < 0.35 && out < 0.55 ? [0.23, 0.225, 0.215] : coat, 1 - 0.6 * Math.max(smoothstep(0.45, 0.6, out), smoothstep(0.5, 0.65, back))) },
    folded: { from: [0.12, 0.27, 0.11], to: [-0.33, 0.28, 0.03], high: 0.08 },
    tail: { from: [-0.26, 0.27, 0], length: 0.13, narrow: 0.05, wide: 0.085, pattern: (along) => (along > 0.3 && along < 0.85 ? shade(coat, 0.4) : WHITE) },
    legs: { at: [-0.03, 0, 0.05], radius: 0.009, colour: [0.55, 0.22, 0.05, 0.2], webbed: true },
  })
}

/** From nearly black to nearly white: hardly two buzzards look alike. `pale` 0..1. */
const buzzardIn = (pale: number): Body => {
  const [brown, cream]: readonly Colour[] = [[0.115, 0.07, 0.04], [0.48 + 0.16 * pale, 0.41 + 0.18 * pale, 0.31 + 0.22 * pale]]
  return bird({
    spine: [
      [-0.19, 0.203, 0.018, 0.015, 0.016], [-0.15, 0.202, 0.044, 0.037, 0.041], [-0.08, 0.198, 0.067, 0.06, 0.066], [0.01, 0.196, 0.08, 0.072, 0.078], [0.09, 0.203, 0.074, 0.071, 0.073], [0.145, 0.217, 0.056, 0.055, 0.058], [0.18, 0.23, 0.045, 0.045, 0.047],
      [0.208, 0.237, 0.041, 0.038, 0.042], [0.23, 0.236, 0.031, 0.028, 0.032], [0.243, 0.233, 0.018, 0.017, 0.019],
    ],
    joints: { body: [0, 0.2], neck: [0.14, 0.215], head: [0.185, 0.23] },
    // A pale band across the breast, streaks below.
    paint: ({ x, y, z }, out) => mix(brown!, cream!, smoothstep(0, -0.7, out.y) * Math.max(band(0.0, 0.05, 0.02, x), smoothstep(0.05 - 0.4 * pale, 0.35 - 0.3 * pale, noise2(x * 24, z * 90 + y * 40)) * (0.55 + 0.4 * pale))),
    beak: { from: [0.236, 0.234], to: [0.262, 0.223], root: [0.0135, 0.0095], tip: [0.003, 0.002], hook: 0.008, paint: ({ x }) => (x < 0.243 ? [0.55, 0.4, 0.05, 0.3] : [0.03, 0.03, 0.035, 0.5]) },
    eye: { at: [0.2225, 0.2455, 0.0315], radius: 0.0052 },
    // From below: a dark rim around pale flight feathers with fine bars, dark wrists.
    wing: {
      root: [0.08, 0.24, 0.05], length: 0.56, chord: 0.24, wrist: 0.06, fingers: 5,
      pattern: (out, back) => (out > 0.9 || back > 0.88 ? shade(brown!, 0.35) : back < 0.36 || Math.hypot((out - 0.46) * 2.2, back - 0.3) < 0.2 ? shade(brown!, 0.9) : mix(cream!, brown!, Math.sin(back * 60) > 0.4 ? 0.38 : 0.08)),
    },
    folded: { from: [0.1, 0.21, 0.07], to: [-0.27, 0.2, 0.03], high: 0.06 },
    tail: { from: [-0.14, 0.205, 0], length: 0.19, narrow: 0.05, wide: 0.15, pattern: (along) => (along > 0.88 ? shade(brown!, 0.4) : mix(cream!, brown!, Math.sin(along * 55) > 0.2 ? 0.55 : 0.15)) },
    legs: { at: [-0.02, 0, 0.035], radius: 0.007, colour: [0.5, 0.36, 0.05, 0.2] },
  })
}
export const buzzard = (): Body => buzzardIn(0)
export const buzzardPale = (): Body => buzzardIn(1)
