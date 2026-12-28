import { between, type Random } from '../../core/random'
import { buzzAt, evenedTo, noiseOf, type Samples } from '../samples'
import type { LoopName } from './murmurs'

/*
 * A few seconds of sound that repeat without a seam: whatever is added near the end goes on at the beginning. Pure code, like
 * foley.ts.
 */

interface Loop { readonly rate: number; readonly make: (random: Random) => Samples }

/** All loops are equally strong, or the levels of the murmurs would mean something else for each of them. */
const STRENGTH = 0.577

const NOISE = { rate: 48_000, seconds: 5 } as const
const noise = (random: Random): Samples => evenedTo(noiseOf(NOISE.rate * NOISE.seconds, random), STRENGTH)

/** Noise that is made of single crackles: so many a second, and each is gone after so many seconds. */
const CRACKLE = { rate: 32_000, seconds: 5, perSecond: 620, gone: 0.006 } as const
/** Leaves that rub, and drops that hit something. */
const crackle = (random: Random): Samples => {
  const { rate, seconds, perSecond, gone } = CRACKLE
  const samples = new Float32Array(rate * seconds)
  const [keeps, chance] = [10 ** (-3 / (gone * rate)), perSecond / rate]
  let size = 0
  for (let i = 0; i < samples.length; i++) {
    // A few are much louder than the others.
    if (random() < chance) size += 0.15 + 0.85 * random() ** 3
    samples[i] = (random() * 2 - 1) * size
    size *= keeps
  }
  // The last ones die away at the beginning.
  for (let i = 0; size > 1e-4; i++, size *= keeps) samples[i]! += (random() * 2 - 1) * size
  return evenedTo(samples, STRENGTH)
}

/** Drops on a hood: so many a second, each a dull knock (hertz) of so many seconds. */
const TAPS = { rate: 16_000, seconds: 11, perSecond: 24, hertz: [260, 720], gone: [0.02, 0.045] } as const
const taps = (random: Random): Samples => {
  const { rate, seconds, perSecond } = TAPS
  const samples = new Float32Array(rate * seconds)
  for (let n = 0; n < perSecond * seconds; n++) {
    // One in every slot, and none much louder than the others: whatever stands out would be heard each time it comes round.
    const first = Math.floor(((n + random()) / (perSecond * seconds)) * samples.length)
    const [f, gone, size] = [between(random, ...TAPS.hertz), between(random, ...TAPS.gone), between(random, 0.45, 1)]
    // Every value of a sine follows from the two before it, and every loudness from the last one: this is made while somebody walks.
    const [turn, keeps] = [2 * Math.cos((2 * Math.PI * f) / rate), 10 ** (-3 / (gone * rate))]
    let [wave, before, level] = [0, -Math.sin((2 * Math.PI * f) / rate), size]
    for (let i = 0; i < gone * rate; i++) {
      const fades = level * Math.min(1, i / (0.0015 * rate))
      samples[(first + i) % samples.length]! += fades * (wave + 0.35 * (random() * 2 - 1))
      const next = turn * wave - before
      before = wave
      wave = next
      level *= keeps
    }
  }
  return evenedTo(samples, STRENGTH)
}

/** Flies and wild bees high in the leaves: how many, and the pitch of their wings, hertz. */
const SWARM = { rate: 8000, seconds: 5, count: 7, hertz: [165, 285] } as const
const swarm = (random: Random): Samples => {
  const { rate, seconds, count } = SWARM
  const samples = new Float32Array(rate * seconds)
  for (let n = 0; n < count; n++) {
    // Whole numbers of turns in the loop, or it would jump where it begins again.
    const step = Math.round(between(random, ...SWARM.hertz) * seconds) / samples.length
    const [swells, begins, phase] = [1 + Math.floor(random() * 3), random(), random()]
    let level = 0
    for (let i = 0; i < samples.length; i++) {
      if (i % 16 === 0) level = 0.55 + 0.45 * Math.sin(2 * Math.PI * (begins + (swells * i) / samples.length))
      samples[i]! += level * buzzAt((phase + i * step) % 1)
    }
  }
  return evenedTo(samples, STRENGTH)
}

export const LOOPS: Readonly<Record<LoopName, Loop>> = {
  crackle: { rate: CRACKLE.rate, make: crackle }, noise: { rate: NOISE.rate, make: noise }, swarm: { rate: SWARM.rate, make: swarm }, taps: { rate: TAPS.rate, make: taps },
}
