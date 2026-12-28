import { clamp01, lerp, smoothstep } from '../../core/math'
import { between, type Random } from '../../core/random'
import { buzzAt, scaledTo, withEdges, type Samples } from '../samples'

/*
 * Short sounds of the forest as finished samples, made of tones that die away and of noise. Each fades in and out by itself, so
 * that it is whole however late the browser gets to it. Pure code: what plays them is in surroundings.ts.
 */

/** Nothing here has notes above 10 kHz, samples a second. */
export const FOLEY_RATE = 24_000
const PEAK = 0.9
/** How every sound fades at its ends, seconds. */
const EDGE = { begins: 0.0015, ends: 0.02 } as const

const silence = (seconds: number): Samples => new Float32Array(Math.round(FOLEY_RATE * seconds))

const finished = (samples: Samples): Samples => withEdges(scaledTo(samples, PEAK), FOLEY_RATE * EDGE.begins, FOLEY_RATE * EDGE.ends)

/** What is left of a sound after each sample, if it is gone (-60 dB) after `seconds`. */
const keepsOf = (seconds: number): number => 10 ** (-3 / (seconds * FOLEY_RATE))

interface Ring { readonly at: number; /** Hertz at the beginning and at the end. */ readonly from: number; readonly to?: number; readonly seconds: number; readonly size: number; readonly attack?: number }
/** Adds a tone: a quick rise, then it dies away. */
const ring = (into: Samples, { at, from, to = from, seconds, size, attack = 0.002 }: Ring): void => {
  const [first, rises, keeps] = [Math.round(at * FOLEY_RATE), attack * FOLEY_RATE, keepsOf(seconds - attack)]
  const count = Math.min(Math.round(seconds * FOLEY_RATE), into.length - first)
  const [step, bend] = [(2 * Math.PI * from) / FOLEY_RATE, (2 * Math.PI * (to - from)) / FOLEY_RATE / (seconds * FOLEY_RATE)]
  let [angle, level] = [0, size]
  for (let i = 0; i < count; i++) {
    into[first + i]! += (i < rises ? level * smoothstep(0, rises, i) : level *= keeps) * Math.sin(angle)
    angle += step + bend * i
  }
}

interface Puff extends Ring { /** How narrow the noise is around its middle: 0.5 wide, 5 nearly a tone. */ readonly q: number }
/** Whatever changes slowly is worked out anew every so many samples. */
const TUNE_EVERY = 32
/** Adds noise around a middle that may move, and that dies away. */
const puff = (into: Samples, { at, from, to = from, q, seconds, size, attack = 0.002 }: Puff, random: Random): void => {
  const [first, rises, keeps] = [Math.round(at * FOLEY_RATE), attack * FOLEY_RATE, keepsOf(seconds - attack)]
  const whole = Math.round(seconds * FOLEY_RATE)
  const count = Math.min(whole, into.length - first)
  let [low, band, g, damp, level] = [0, 0, 0, 0, size / q]
  for (let i = 0; i < count; i++) {
    if (i % TUNE_EVERY === 0) {
      g = Math.tan((Math.PI * lerp(from, to, i / whole)) / FOLEY_RATE)
      damp = 1 / (1 + g * (g + 1 / q))
    }
    // A state variable filter: it stays calm while its middle moves.
    const middle = damp * (band + g * (random() * 2 - 1 - low))
    const deep = low + g * middle
    band = 2 * middle - band
    low = 2 * deep - low
    into[first + i]! += (i < rises ? level * smoothstep(0, rises, i) : level *= keeps) * middle
  }
}

/** `count` moments between `from` and `to`, seconds. */
const moments = (count: number, from: number, to: number, random: Random): readonly number[] => Array.from({ length: Math.round(count) }, () => between(random, from, to))

/** A bumblebee flies past and looks at a flower or two. */
const bumblebee = (random: Random): Samples => {
  const seconds = between(random, 3.6, 5.6)
  const [samples, pitch, nearest, near] = [silence(seconds), between(random, 138, 176), between(random, 0.42, 0.58), between(random, 0.1, 0.15)]
  const [slow, slower] = [between(random, 1.1, 2.1), between(random, 0.3, 0.6)]
  let [turns, step, level] = [0, 0, 0]
  for (let i = 0; i < samples.length; i++) {
    if (i % TUNE_EVERY === 0) {
      const t = i / FOLEY_RATE
      const away = (t / seconds - nearest) / near
      // Lower when it has passed.
      step = (pitch * (1 + 0.02 * Math.sin(2 * Math.PI * slow * t) + 0.015 * Math.sin(2 * Math.PI * slower * t) - 0.012 * Math.tanh(away))) / FOLEY_RATE
      // From out of hearing and back there: distance alone would leave it a twelfth of its loudness at both ends.
      level = ((1 + 0.2 * Math.sin(2 * Math.PI * 7.3 * t)) * Math.sin((Math.PI * t) / seconds) ** 2) / (1 + away * away)
    }
    turns = (turns + step) % 1
    samples[i] = level * buzzAt(turns)
  }
  return finished(samples)
}

/** Two trunks that rub: they hold and slip many times a second, and each slip lets the wood ring. */
const creak = (random: Random): Samples => {
  const seconds = between(random, 0.7, 1.7)
  const samples = silence(seconds + 0.12)
  const wood = [between(random, 190, 310), between(random, 480, 720), between(random, 980, 1350)]
  const [slow, fast] = [between(random, 9, 14), between(random, 24, 40)]
  let at = 0.02
  while (at < seconds) {
    const swell = Math.sin((Math.PI * at) / seconds)
    for (const [n, from] of wood.entries()) ring(samples, { at, from: from * (0.97 + 0.08 * swell), seconds: 0.06 / (n + 1), size: swell * [0.6, 0.4, 0.12][n]! * between(random, 0.6, 1), attack: 0.0015 })
    at += between(random, 0.85, 1.15) / lerp(slow, fast, swell)
  }
  return finished(samples)
}

/** A drop from a twig lands on wet leaves. */
const drip = (random: Random): Samples => {
  const samples = silence(0.13)
  ring(samples, { at: 0.002, from: between(random, 420, 900), to: between(random, 330, 420), seconds: 0.06, size: 0.7 })
  puff(samples, { at: 0.002, from: between(random, 1300, 2600), q: 0.8, seconds: between(random, 0.03, 0.07), size: 0.9 }, random)
  return finished(samples)
}

/** Water that swallows air between stones. */
const gurgle = (random: Random): Samples => {
  const seconds = between(random, 0.5, 1.2)
  const samples = silence(seconds + 0.16)
  for (const at of moments(between(random, 5, 11), 0, seconds, random)) {
    const from = between(random, 190, 470)
    ring(samples, { at, from, to: from * between(random, 1.15, 1.5), seconds: between(random, 0.06, 0.14), size: between(random, 0.3, 1), attack: 0.008 })
  }
  return finished(samples)
}

/** A crack runs through the ice of a pond. High notes travel faster in ice, so from afar they arrive first. */
const iceSong = (random: Random): Samples => {
  const samples = silence(2.4)
  const [top, arrives] = [between(random, 1900, 2900), between(random, 0.05, 0.1)]
  for (const [at, size] of [[0.01, 1], [between(random, 0.24, 0.5), 0.45], [between(random, 0.6, 0.95), 0.2]] as const) {
    const [first, rises, keeps] = [Math.round(at * FOLEY_RATE), 0.004 * FOLEY_RATE, keepsOf(1.5)]
    let [angle, step, level] = [0, 0, size]
    for (let i = 0; first + i < samples.length; i++) {
      if (i % (TUNE_EVERY / 4) === 0) step = (2 * Math.PI * Math.max(95, top / (1 + i / FOLEY_RATE / arrives) ** 1.7)) / FOLEY_RATE
      samples[first + i]! += (i < rises ? level * smoothstep(0, rises, i) : level *= keeps) * Math.sin(angle)
      angle += step
    }
  }
  ring(samples, { at: 0.02, from: between(random, 72, 105), seconds: 1.6, size: 0.3, attack: 0.05 })
  return finished(samples)
}

/** A small wave runs up the bank and back. */
const lap = (random: Random): Samples => {
  const seconds = between(random, 0.6, 1.1)
  const samples = silence(seconds + 0.2)
  const top = between(random, 520, 820)
  puff(samples, { at: 0, from: 240, to: top, q: 1.5, seconds: seconds * 0.8, size: 0.7, attack: seconds * 0.35 }, random)
  puff(samples, { at: seconds * 0.4, from: top, to: 280, q: 1.3, seconds: seconds * 0.6 + 0.1, size: 0.4, attack: seconds * 0.2 }, random)
  for (const at of moments(between(random, 1, 4), seconds * 0.3, seconds, random)) {
    const from = between(random, 240, 520)
    ring(samples, { at, from, to: from * 1.3, seconds: 0.09, size: between(random, 0.1, 0.35), attack: 0.01 })
  }
  return finished(samples)
}

/** A dry leaf touches a few twigs and lies down. */
const leafLands = (random: Random): Samples => {
  const seconds = between(random, 0.25, 0.7)
  const samples = silence(seconds + 0.1)
  for (const at of moments(between(random, 3, 8), 0, seconds, random)) puff(samples, { at, from: between(random, 2600, 5200), q: 1.4, seconds: between(random, 0.012, 0.035), size: between(random, 0.2, 0.7) }, random)
  puff(samples, { at: seconds, from: 3000, q: 0.6, seconds: 0.09, size: 0.8, attack: 0.012 }, random)
  return finished(samples)
}

/** An acorn hits a twig or two and drops into the leaves. */
const nut = (random: Random): Samples => {
  const samples = silence(0.75)
  const hits = Math.round(between(random, 1, 3))
  for (let n = 0; n < hits; n++) ring(samples, { at: 0.004 + n * between(random, 0.09, 0.17), from: between(random, 850, 1500), seconds: 0.035, size: between(random, 0.35, 0.8) })
  const lands = 0.06 + hits * 0.16
  ring(samples, { at: lands, from: between(random, 170, 240), to: 120, seconds: 0.1, size: 0.8 })
  puff(samples, { at: lands, from: between(random, 1700, 2700), q: 0.5, seconds: 0.14, size: 0.8, attack: 0.004 }, random)
  return finished(samples)
}

/** Snow slides off a branch, falls, and its powder comes after it. */
const snowSlide = (random: Random): Samples => {
  const [slides, lands] = [between(random, 0.35, 0.6), between(random, 0.55, 0.8)]
  const samples = silence(2)
  puff(samples, { at: 0, from: between(random, 1500, 2100), to: 700, q: 0.5, seconds: slides + 0.35, size: 0.4, attack: slides * 0.6 }, random)
  ring(samples, { at: lands, from: between(random, 95, 130), to: 62, seconds: 0.26, size: 0.7, attack: 0.012 })
  puff(samples, { at: lands, from: 520, to: 260, q: 0.6, seconds: 0.4, size: 1, attack: 0.015 }, random)
  puff(samples, { at: lands + 0.1, from: 3400, q: 0.5, seconds: 1, size: 0.1, attack: 0.2 }, random)
  return finished(samples)
}

/** Somewhere a twig breaks. */
const twig = (random: Random): Samples => {
  const samples = silence(0.42)
  for (const [n, at] of [0.003, ...moments(between(random, 1, 3), 0.012, 0.07, random)].entries()) {
    puff(samples, { at, from: between(random, 1100, 2300), q: 0.9, seconds: between(random, 0.02, 0.05), size: n === 0 ? 1 : between(random, 0.3, 0.8), attack: 0.0006 }, random)
    ring(samples, { at, from: between(random, 420, 760), seconds: 0.05, size: 0.35, attack: 0.001 })
  }
  // Whoever stepped on it moves some leaves.
  puff(samples, { at: 0.13, from: 2300, q: 0.5, seconds: 0.25, size: 0.07, attack: 0.06 }, random)
  return finished(samples)
}

/** A drop falls from a rock into a small pool. */
const wallDrip = (random: Random): Samples => {
  const samples = silence(0.5)
  const from = between(random, 680, 1250)
  puff(samples, { at: 0.001, from: 3000, q: 0.8, seconds: 0.012, size: 0.35 }, random)
  ring(samples, { at: 0.012, from, to: from * between(random, 1.18, 1.4), seconds: between(random, 0.12, 0.22), size: 1, attack: 0.004 })
  ring(samples, { at: 0.05, from: from * 0.55, to: from * 0.62, seconds: 0.18, size: 0.25, attack: 0.01 })
  return finished(samples)
}

/** The sound of each: a new one every time it is asked for. By the alphabet. */
export const FOLEY = { bumblebee, creak, drip, gurgle, iceSong, lap, leafLands, nut, snowSlide, twig, wallDrip } as const satisfies Readonly<Record<string, (random: Random) => Samples>>
export type FoleyName = keyof typeof FOLEY

/** Rock walls: when their first answers come back, seconds, and how long the last of them can be heard. */
const WALLS = { answers: [0.018, 0.031, 0.047, 0.066, 0.092, 0.127, 0.171], fades: 1.1, seconds: 1.4 } as const

/** What comes back from rock walls on both sides after a click, for one ear. */
export const wallEcho = (rate: number, random: Random): Samples => {
  const samples = new Float32Array(Math.round(rate * WALLS.seconds))
  let low = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate
    low += (random() * 2 - 1 - low) * lerp(0.5, 0.12, clamp01(t / WALLS.fades))
    samples[i] = 0.3 * low * smoothstep(0.012, 0.06, t) * 10 ** ((-3 * t) / WALLS.fades) * smoothstep(WALLS.seconds, WALLS.seconds - 0.1, t)
  }
  for (const [n, answer] of WALLS.answers.entries()) {
    const at = Math.round(rate * answer * between(random, 0.92, 1.08))
    // Rock is rough: an answer is a short smear and not a click.
    for (let i = 0; i < rate * 0.002; i++) samples[at + i]! += (random() * 2 - 1) * 0.5 * 0.72 ** n
  }
  return samples
}
