import { between, type Random } from '../../core/random'
import type { LoopName } from './murmurs'
import { buzzAt, evenedTo, type Samples } from '../samples'

/*
 * A few seconds of sound that repeat without a seam: whatever is added near the end goes on at the beginning. Pure code, like
 * foley.ts.
 */

interface Loop { readonly rate: number; readonly make: (random: Random) => Samples }

/** All loops are equally strong, or the levels of the murmurs would mean something else for each of them. */
const STRENGTH = 0.577

const NOISE = { rate: 48_000, seconds: 5 } as const
const noise = (random: Random): Samples => {
  const samples = new Float32Array(NOISE.rate * NOISE.seconds)
  for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1
  return evenedTo(samples, STRENGTH)
}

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
    for (let i = 0; i < gone * rate; i++) {
      const t = i / rate
      const fades = Math.min(1, t / 0.0015) * 10 ** ((-3 * t) / gone)
      samples[(first + i) % samples.length]! += size * fades * (Math.sin(2 * Math.PI * f * t) + 0.35 * (random() * 2 - 1))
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
