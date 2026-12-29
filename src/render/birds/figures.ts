import { HABITS, type SkyBird } from '../../config/skyBirds'
import { smoothstep } from '../../core/math'
import { mix, shade } from '../animals/coat'
import type { Colour } from '../animals/shells'

/** One ring of a body: how far ahead it is, its radius and how high its middle lies, metres. */
export type Ring = readonly [ahead: number, radius: number, up?: number]
/** The outline of a wing: share of the way to the tip, and how far its front and back edges lie ahead of the shoulder, metres. */
export type Rib = readonly [out: number, front: number, back: number]
/** The outline of a tail from its root: how far behind that, and how far to the side, metres. */
export type Feather = readonly [behind: number, aside: number]

/** `out`: 0 at the body, 1 at the tip. `back`: 0 at the front edge, 1 at the back one. */
export type WingPaint = (out: number, back: number) => Colour

/** What a bird in the air looks like: seen from below, from the side or from behind, and never for long. */
export interface Figure {
  readonly body: readonly Ring[]
  /** `up`: 1 on the back, -1 on the belly. */
  readonly coat: (ahead: number, up: number) => Colour
  readonly wing: readonly Rib[]
  /** So many long feathers stand apart at the tip. */
  readonly fingers: number
  readonly wings: { readonly top: WingPaint; readonly below: WingPaint }
  readonly tail: readonly Feather[]
  readonly tails: (behind: number) => Colour
  /** Feet that are stretched out behind the tail: from the hip to their end, metres. */
  readonly legs?: { readonly from: number; readonly to: number; readonly colour: Colour }
  /** How the wings are held in a glide: up from the shoulder, and from the wrist on, radians. */
  readonly rest: readonly [shoulder: number, wrist: number]
  /** How far they beat, radians. */
  readonly stroke: number
}

const BLACK: Colour = [0.014, 0.014, 0.017]
const WHITE: Colour = [0.72, 0.72, 0.7]

/** A wing for a bird of this span: how wide it is at the body, how far its tip lies back, and how pointed it is. */
const wingOf = (bird: SkyBird, chord: number, { back, tip, bulge = 0.12 }: { readonly back: number; readonly tip: number; readonly bulge?: number }): readonly Rib[] => {
  const half = HABITS[bird].span / 2
  return [0.06, 0.18, 0.3, 0.42, 0.55, 0.68, 0.8, 0.9, 0.97, 1].map((out): Rib => {
    // The wrist is the foremost part of a wing. From there on it is swept back.
    const front = chord * 0.62 + half * bulge * Math.sin(Math.min(1, out / 0.42) * Math.PI * 0.5) - half * back * smoothstep(0.38, 1.25, out) * 2
    const wide = chord * (1 - (1 - tip) * smoothstep(0.35, 1.02, out) ** 1.1)
    return [out, front, front - wide]
  })
}

const all = (colour: Colour): WingPaint => () => colour
/** Long feathers dark, and what covers them in another colour. */
const twoTone = (covers: Colour, feathers: Colour, border = 0.45, from = 0.6): WingPaint => (out, back) =>
  mix(covers, feathers, Math.max(smoothstep(border - 0.08, border + 0.08, back), smoothstep(from - 0.05, from + 0.08, out)))

const swallow: Figure = {
  body: [[-0.045, 0.004], [-0.03, 0.013], [-0.005, 0.018], [0.025, 0.0195], [0.048, 0.015], [0.062, 0.0135], [0.074, 0.007], [0.082, 0.001]],
  coat: (ahead, up) => (up > 0.1 ? [0.012, 0.022, 0.07] : ahead > 0.052 ? [0.2, 0.03, 0.012] : [0.62, 0.55, 0.44]),
  wing: wingOf('swallow', 0.05, { back: 0.36, tip: 0.08, bulge: 0.16 }), fingers: 0,
  wings: { top: all([0.012, 0.02, 0.055]), below: twoTone([0.42, 0.37, 0.3], [0.05, 0.052, 0.06], 0.4, 0.45) },
  tail: [[0, 0.012], [0.028, 0.018], [0.04, 0.026], [0.1, 0.042], [0.042, 0.012], [0.03, 0]], tails: () => [0.02, 0.025, 0.045],
  rest: [0.02, -0.06], stroke: 0.75,
}
const gull: Figure = {
  body: [[-0.13, 0.008], [-0.09, 0.034], [-0.02, 0.054], [0.06, 0.055], [0.11, 0.041], [0.14, 0.035], [0.165, 0.033], [0.185, 0.022], [0.2, 0.01], [0.225, 0.003]],
  coat: (ahead, up) => (ahead > 0.19 ? [0.42, 0.36, 0.08] : up > 0.45 && ahead < 0.09 && ahead > -0.08 ? [0.34, 0.37, 0.41] : WHITE),
  wing: wingOf('gull', 0.135, { back: 0.3, tip: 0.12, bulge: 0.13 }), fingers: 0,
  wings: { top: (out, back) => (out > 0.86 ? BLACK : back > 0.9 ? WHITE : [0.34, 0.37, 0.41]), below: (out, back) => (out > 0.88 ? [0.05, 0.05, 0.055] : back > 0.5 && out > 0.5 ? [0.4, 0.41, 0.42] : WHITE) },
  tail: [[0, 0.03], [0.05, 0.05], [0.115, 0.066], [0.118, 0]], tails: () => WHITE,
  rest: [0.24, -0.42], stroke: 0.55,
}
const GREY: Colour = [0.17, 0.2, 0.255]
const pigeon: Figure = {
  body: [[-0.12, 0.01], [-0.09, 0.034], [-0.03, 0.058], [0.04, 0.066], [0.09, 0.054], [0.125, 0.034], [0.15, 0.026], [0.172, 0.025], [0.188, 0.014], [0.205, 0.004]],
  coat: (ahead, up) => (ahead > 0.186 ? [0.5, 0.3, 0.08] : ahead > 0.105 && ahead < 0.14 && Math.abs(up) < 0.55 ? WHITE : up < 0.1 && ahead > 0.02 && ahead < 0.13 ? [0.29, 0.17, 0.17] : GREY),
  wing: wingOf('pigeon', 0.14, { back: 0.24, tip: 0.2, bulge: 0.15 }), fingers: 0,
  // The white crescent across the wing tells it from every other pigeon.
  wings: { top: (out, back) => (out > 0.42 && out < 0.52 && back < 0.75 ? WHITE : out >= 0.52 ? [0.045, 0.047, 0.055] : [0.16, 0.18, 0.22]), below: twoTone([0.24, 0.27, 0.32], [0.12, 0.13, 0.15], 0.55, 0.62) },
  tail: [[0, 0.03], [0.07, 0.052], [0.15, 0.066], [0.16, 0]], tails: (behind) => (behind > 0.105 ? [0.035, 0.036, 0.042] : behind > 0.07 ? [0.3, 0.32, 0.36] : GREY),
  rest: [0.14, -0.06], stroke: 0.78,
}
const crowLike = (bird: SkyBird, size: number, tail: readonly Feather[], bill: Colour): Figure => ({
  body: ([[-0.14, 0.01], [-0.1, 0.034], [-0.02, 0.058], [0.06, 0.06], [0.11, 0.045], [0.14, 0.037], [0.172, 0.035], [0.196, 0.026], [0.212, 0.014], [0.25, 0.003]] as const).map(([ahead, radius]): Ring => [ahead * size, radius * size]),
  coat: (ahead, up) => (ahead > 0.205 * size ? bill : up > 0.3 ? [0.02, 0.022, 0.032] : BLACK),
  wing: wingOf(bird, 0.17 * size, { back: 0.12, tip: 0.62, bulge: 0.12 }), fingers: 5,
  wings: { top: twoTone([0.02, 0.022, 0.032], BLACK), below: twoTone([0.016, 0.016, 0.02], [0.035, 0.036, 0.042], 0.5, 0.6) },
  tail, tails: () => BLACK, rest: [0.08, -0.05], stroke: 0.6,
})
const rook = crowLike('rook', 1, [[0, 0.03], [0.09, 0.05], [0.15, 0.058], [0.175, 0.03], [0.18, 0]], [0.16, 0.15, 0.14])
/** A long wedge of a tail, a heavy bill and a longer neck. */
const raven: Figure = { ...crowLike('raven', 1.32, [[0, 0.036], [0.12, 0.062], [0.19, 0.07], [0.27, 0.028], [0.285, 0]], BLACK), rest: [0.03, -0.07], stroke: 0.52 }
const starling: Figure = {
  body: [[-0.05, 0.005], [-0.035, 0.017], [0, 0.026], [0.035, 0.026], [0.058, 0.019], [0.075, 0.017], [0.088, 0.01], [0.112, 0.001]],
  coat: (ahead) => (ahead > 0.09 ? [0.22, 0.17, 0.06] : [0.03, 0.027, 0.034]),
  wing: wingOf('starling', 0.07, { back: 0.3, tip: 0.1, bulge: 0.12 }), fingers: 0, wings: { top: all([0.035, 0.03, 0.028]), below: all([0.09, 0.075, 0.062]) },
  tail: [[0, 0.013], [0.035, 0.02], [0.058, 0.024], [0.056, 0]], tails: () => [0.035, 0.03, 0.03], rest: [0, 0], stroke: 0.8,
}
const fieldfare: Figure = {
  body: [[-0.062, 0.006], [-0.045, 0.02], [0, 0.031], [0.045, 0.031], [0.07, 0.022], [0.09, 0.0195], [0.106, 0.012], [0.127, 0.001]],
  coat: (ahead, up) => (ahead > 0.108 ? [0.4, 0.3, 0.06] : up < -0.15 ? (ahead > 0.02 ? [0.36, 0.25, 0.12] : WHITE) : ahead > 0.06 || ahead < -0.03 ? [0.19, 0.2, 0.225] : [0.13, 0.06, 0.032]),
  wing: wingOf('fieldfare', 0.078, { back: 0.24, tip: 0.2, bulge: 0.12 }), fingers: 0,
  // White under the wings: they seem to blink as they beat.
  wings: { top: twoTone([0.12, 0.06, 0.035], [0.05, 0.042, 0.038], 0.6, 0.62), below: twoTone([0.68, 0.68, 0.65], [0.2, 0.18, 0.16], 0.5, 0.66) },
  tail: [[0, 0.016], [0.05, 0.025], [0.098, 0.031], [0.096, 0]], tails: () => [0.024, 0.022, 0.024], rest: [0.03, 0], stroke: 0.78,
}
const mallard: Figure = {
  body: [[-0.17, 0.008], [-0.13, 0.036], [-0.05, 0.066], [0.05, 0.072], [0.13, 0.054], [0.18, 0.035], [0.23, 0.029], [0.27, 0.034], [0.3, 0.029], [0.318, 0.016], [0.36, 0.011], [0.368, 0.002]],
  coat: (ahead, up) => (ahead > 0.312 ? [0.45, 0.4, 0.06] : ahead > 0.212 ? [0.012, 0.075, 0.035] : ahead > 0.198 ? WHITE : ahead > 0.09 ? [0.09, 0.04, 0.025] : ahead < -0.1 ? BLACK : up > 0.35 ? [0.16, 0.13, 0.11] : [0.42, 0.41, 0.39]),
  wing: wingOf('mallard', 0.15, { back: 0.24, tip: 0.14, bulge: 0.13 }), fingers: 0,
  wings: { top: (out, back) => (out < 0.45 && back > 0.6 && back < 0.88 ? [0.05, 0.08, 0.32] : out < 0.47 && back > 0.5 ? WHITE : [0.17, 0.14, 0.12]), below: twoTone([0.66, 0.65, 0.62], [0.3, 0.29, 0.28], 0.55, 0.7) },
  tail: [[0, 0.03], [0.05, 0.045], [0.095, 0.03], [0.1, 0]], tails: () => WHITE, rest: [0.04, 0], stroke: 0.7,
}
const heron: Figure = {
  // The neck is drawn in: a deep bow in front of the breast.
  body: [[-0.2, 0.014], [-0.15, 0.048], [-0.04, 0.085], [0.08, 0.09], [0.17, 0.078, -0.012], [0.24, 0.062, -0.022], [0.29, 0.045, -0.006], [0.33, 0.034, 0.012], [0.372, 0.029, 0.018], [0.4, 0.016, 0.017], [0.5, 0.003, 0.012]],
  coat: (ahead, up) => (ahead > 0.392 ? [0.4, 0.28, 0.07] : ahead > 0.3 ? (up > 0.35 ? BLACK : WHITE) : ahead > 0.19 ? (up < -0.3 ? WHITE : [0.4, 0.4, 0.4]) : up > 0 ? [0.27, 0.3, 0.34] : [0.38, 0.39, 0.4]),
  wing: wingOf('heron', 0.33, { back: 0.05, tip: 0.66, bulge: 0.13 }), fingers: 5,
  wings: { top: twoTone([0.27, 0.3, 0.34], [0.045, 0.048, 0.056], 0.58, 0.62), below: twoTone([0.24, 0.26, 0.29], [0.09, 0.095, 0.105], 0.5, 0.62) },
  tail: [[0, 0.05], [0.09, 0.08], [0.15, 0.085], [0.155, 0]], tails: () => [0.25, 0.28, 0.32], legs: { from: -0.12, to: -0.52, colour: [0.2, 0.17, 0.08] }, rest: [0.24, -0.52], stroke: 0.5,
}
const RED: Colour = [0.42, 0.035, 0.012]
const stork: Figure = {
  body: [[-0.24, 0.014], [-0.18, 0.05], [-0.05, 0.098], [0.09, 0.1], [0.19, 0.07], [0.27, 0.036], [0.36, 0.027], [0.46, 0.026], [0.5, 0.032], [0.54, 0.028], [0.57, 0.015], [0.74, 0.003]],
  coat: (ahead) => (ahead > 0.555 ? RED : WHITE),
  wing: wingOf('stork', 0.33, { back: 0.03, tip: 0.78, bulge: 0.08 }), fingers: 6, wings: { top: twoTone(WHITE, BLACK, 0.42, 0.62), below: twoTone(WHITE, BLACK, 0.42, 0.62) },
  tail: [[0, 0.05], [0.1, 0.085], [0.16, 0.08], [0.165, 0]], tails: () => WHITE, legs: { from: -0.1, to: -0.62, colour: RED }, rest: [0.01, 0.03], stroke: 0.46,
}
const eagle: Figure = {
  body: [[-0.25, 0.02], [-0.18, 0.065], [-0.05, 0.11], [0.1, 0.112], [0.2, 0.085], [0.28, 0.063], [0.34, 0.056], [0.385, 0.044], [0.41, 0.028], [0.47, 0.006]],
  coat: (ahead, up) => (ahead > 0.4 ? [0.5, 0.36, 0.08] : ahead > 0.2 ? [0.32, 0.25, 0.17] : up > 0.2 ? [0.15, 0.1, 0.062] : [0.1, 0.066, 0.042]),
  // Broad boards from the body to the tips.
  wing: wingOf('eagle', 0.46, { back: 0.02, tip: 0.82, bulge: 0.08 }), fingers: 7,
  wings: { top: twoTone([0.17, 0.12, 0.075], [0.05, 0.038, 0.03], 0.5, 0.6), below: twoTone([0.09, 0.06, 0.04], [0.045, 0.034, 0.028], 0.4, 0.6) },
  tail: [[0, 0.07], [0.11, 0.14], [0.19, 0.12], [0.24, 0]], tails: (behind) => (behind > 0.04 ? WHITE : [0.1, 0.066, 0.042]), rest: [0.02, 0.02], stroke: 0.42,
}
const crane: Figure = {
  body: [[-0.24, 0.014], [-0.18, 0.052], [-0.05, 0.1], [0.09, 0.105], [0.2, 0.074], [0.3, 0.034], [0.42, 0.025], [0.58, 0.024], [0.64, 0.03], [0.685, 0.025], [0.71, 0.013], [0.8, 0.002]],
  coat: (ahead, up) => (ahead > 0.7 ? [0.2, 0.18, 0.13] : ahead > 0.36 ? (up > 0.1 && ahead > 0.44 ? WHITE : BLACK) : [0.27, 0.28, 0.3]),
  wing: wingOf('crane', 0.35, { back: 0.04, tip: 0.74, bulge: 0.08 }), fingers: 6, wings: { top: twoTone([0.27, 0.28, 0.3], BLACK, 0.55, 0.6), below: twoTone([0.24, 0.25, 0.27], [0.03, 0.03, 0.034], 0.5, 0.6) },
  tail: [[0, 0.05], [0.09, 0.075], [0.16, 0.07], [0.165, 0]], tails: () => [0.1, 0.1, 0.11], legs: { from: -0.1, to: -0.66, colour: [0.03, 0.03, 0.03] }, rest: [0.03, -0.03], stroke: 0.46,
}
const BROWN: Colour = [0.16, 0.13, 0.1]
const goose: Figure = {
  body: [[-0.26, 0.012], [-0.2, 0.052], [-0.06, 0.1], [0.08, 0.106], [0.18, 0.074], [0.25, 0.043], [0.34, 0.032], [0.42, 0.033], [0.46, 0.029], [0.485, 0.018], [0.53, 0.004]],
  coat: (ahead, up) => (ahead > 0.478 ? [0.48, 0.2, 0.05] : ahead < -0.13 ? WHITE : ahead > 0.24 ? shade(BROWN, 0.7) : up < -0.2 ? shade(BROWN, 1.7) : BROWN),
  wing: wingOf('goose', 0.25, { back: 0.14, tip: 0.34, bulge: 0.1 }), fingers: 4, wings: { top: twoTone([0.25, 0.245, 0.24], [0.07, 0.06, 0.052], 0.45, 0.55), below: twoTone([0.17, 0.155, 0.14], [0.06, 0.055, 0.05], 0.45, 0.6) },
  tail: [[0, 0.045], [0.07, 0.07], [0.13, 0.066], [0.135, 0]], tails: (behind) => (behind > 0.03 && behind < 0.1 ? shade(BROWN, 0.5) : WHITE), rest: [0.07, -0.05], stroke: 0.6,
}

export const FIGURES: Readonly<Record<SkyBird, Figure>> = { swallow, gull, pigeon, rook, raven, starling, fieldfare, mallard, heron, stork, eagle, crane, goose }
