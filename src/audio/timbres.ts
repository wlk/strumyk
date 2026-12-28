import type { Random } from '../core/random'
import { scaledTo, withEdges, type Samples } from './samples'

/*
 * What the instruments sound like, as numbers: strengths of harmonics for those that hold a note, finished samples for those that
 * are plucked. Nothing here knows the browser, see instruments.ts for that.
 */

export const hertz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12)

/** Strength of the harmonics, from the first one on. */
export type Harmonics = readonly number[]
/** A wooden flute: nearly a pure tone, and breath, which comes from noise. */
export const FLUTE: Harmonics = [1, 0.34, 0.13, 0.05, 0.025, 0.01]
/** The low register of a clarinet: a tube closed at one end has the odd ones. */
export const REED: Harmonics = [1, 0.03, 0.42, 0.04, 0.22, 0.04, 0.11, 0.03, 0.05, 0.02, 0.02]

/** An "oo" of low voices: where the mouth resounds, how wide, hertz, and how strongly. */
const VOWEL = [
  { at: 330, wide: 110, size: 1 },
  { at: 720, wide: 130, size: 0.42 },
  { at: 2350, wide: 220, size: 0.03 },
] as const
/** A voice gets weaker toward its high harmonics by this power of their number. */
const TILT = 0.7
const HIGHEST_HARMONIC = 5000

/** The harmonics of a voice that sings a note. High notes open the mouth further, or they would hardly be heard. */
export const vowelAt = (f: number): Harmonics => {
  const raw = Array.from({ length: Math.floor(HIGHEST_HARMONIC / f) }, (_, n) => {
    const at = (n + 1) * f
    return VOWEL.reduce((sum, { at: middle, wide, size }, formant) => sum + size / (1 + ((at - (formant === 0 ? Math.max(middle, f) : middle)) / wide) ** 2), 0) / (n + 1) ** TILT
  })
  const most = Math.max(...raw)
  return raw.map((size) => size / most)
}

/** Plucked notes are finished samples, so many a second. They have next to nothing above 8 kHz, and at twice the rate they would need twice the memory. */
export const PLUCK_RATE = 24_000

export interface StringKind {
  /** Length of the samples, seconds, and time until the note is gone, for a note of 200 Hz: higher ones are shorter. */
  readonly seconds: number
  readonly rings: number
  /** How soft the finger is, 0..1, and how fast the high notes die, 0..0.5. Both smooth from one sample to the next, so they belong to `PLUCK_RATE`. */
  readonly finger: number
  readonly dull: number
  /** Where it is plucked, as a share of its length: near the middle it sounds round, near the end thin. */
  readonly at: number
}
export const STRINGS = {
  harp: { seconds: 4, rings: 7, finger: 0.81, dull: 0.066, at: 0.42 },
  pluck: { seconds: 3, rings: 5.5, finger: 0.3, dull: 0.067, at: 0.13 },
} as const satisfies Readonly<Record<string, StringKind>>

const PEAK = 0.9
/** Every note fades in and out by itself, seconds. */
const EDGE = { begins: 0.002, ends: 0.45 } as const
const finished = (samples: Samples): Samples => withEdges(scaledTo(samples, PEAK), PLUCK_RATE * EDGE.begins, PLUCK_RATE * EDGE.ends)

/** What the finger leaves on the string when it lets go: noise without its high notes, which is a wave as long as the string. */
const plucked = (length: number, { finger, at }: StringKind, random: Random): Float32Array => {
  let last = 0
  // Twice around, so that the smoothing has no seam.
  const smooth = Float32Array.from({ length: 2 * length }, () => (last = last * finger + (random() * 2 - 1) * (1 - finger))).subarray(length)
  const offset = Math.max(1, Math.round(at * length))
  const wave = smooth.map((value, i) => value - smooth[(i + length - offset) % length]!)
  const mean = wave.reduce((sum, value) => sum + value, 0) / length
  return wave.map((value) => value - mean)
}

/** A string that was plucked (Karplus and Strong): a wave runs around in it and gets softer and duller each time. */
export const stringSamples = (f: number, kind: StringKind, random: Random): Samples => {
  const { seconds, rings, dull } = kind
  const samples = new Float32Array(Math.round(PLUCK_RATE * seconds))
  // Smoothing delays the wave by `dull` samples; the all-pass filter adds the rest of a sample that is missing to the pitch.
  const period = PLUCK_RATE / f
  const whole = Math.floor(period - dull - 0.1)
  const fraction = period - dull - whole
  const bend = (1 - fraction) / (1 + fraction)
  const keeps = 10 ** ((-3 * period) / (PLUCK_RATE * rings * Math.min(1.2, (200 / f) ** 0.5)))
  const line = plucked(whole, kind, random)
  let [lastOut, lastLow, back] = [0, 0, 0]
  for (let i = 0, p = 0; i < samples.length; i++) {
    const out = line[p]!
    const low = (1 - dull) * out + dull * lastOut
    back = bend * low + lastLow - bend * back
    lastOut = out
    lastLow = low
    line[p] = back * keeps
    samples[i] = out
    p = p + 1 === whole ? 0 : p + 1
  }
  return finished(samples)
}

/** The tongue of a kalimba: its tone, and two that are not in tune with it and gone at once. Ratio, strength, and seconds until it is gone. */
const TINE = [[1, 1, 2.4], [2, 0.1, 1], [5.42, 0.09, 0.22]] as const
/** The wooden box under it: hertz, strength and seconds, and the thumb that leaves it, which is a brush of dull noise. */
const BOX = { hertz: 165, size: 0.22, rings: 0.12, thumb: 0.1, brush: 0.02, soft: 0.36 } as const
const TINE_SECONDS = 2.6
const HIGHEST_PARTIAL = 7000

export const tineSamples = (f: number, random: Random): Samples => {
  const samples = new Float32Array(Math.round(PLUCK_RATE * TINE_SECONDS))
  /** Adds a tone that is gone after some seconds. */
  const add = (hertz: number, size: number, rings: number): void => {
    const [step, keeps] = [(2 * Math.PI * hertz) / PLUCK_RATE, 10 ** (-3 / (rings * PLUCK_RATE))]
    let level = size
    for (let i = 0; i < Math.min(samples.length, rings * PLUCK_RATE); i++, level *= keeps) samples[i]! += level * Math.sin(step * i)
  }
  for (const [ratio, size, rings] of TINE) if (ratio * f < HIGHEST_PARTIAL) add(ratio * f, size, rings)
  add(BOX.hertz, BOX.size, BOX.rings)
  let brushed = 0
  for (let i = 0; i < BOX.brush * 2 * PLUCK_RATE; i++) {
    brushed += (random() * 2 - 1 - brushed) * BOX.soft
    samples[i]! += BOX.thumb * 10 ** ((-3 * i) / (BOX.brush * PLUCK_RATE)) * brushed
  }
  return finished(samples)
}

/** Time until the first sound comes back, seconds, and how quickly the rest of it dies away. */
const ROOM = { answers: 0.03, fades: 3.2 } as const

/** What comes back from the forest after a click, for one ear. High notes die first, as in open woodland. */
export const roomSamples = (rate: number, seconds: number, random: Random): Samples => {
  const samples = new Float32Array(Math.floor(rate * seconds))
  let low = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / samples.length
    const smooth = 0.25 + 0.7 * t
    low = low * smooth + (random() * 2 - 1) * (1 - smooth)
    samples[i] = low * (1 - t) ** ROOM.fades * Math.min(1, i / (rate * ROOM.answers)) * 0.9
  }
  return samples
}
