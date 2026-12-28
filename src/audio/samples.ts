import { smoothstep } from '../core/math'
import type { Random } from '../core/random'

/** Finished sound, -1..1. */
export type Samples = Float32Array<ArrayBuffer>

/** Plain noise, -1..1. */
export const noiseOf = (length: number, random: Random): Samples => {
  const samples = new Float32Array(length)
  for (let i = 0; i < length; i++) samples[i] = random() * 2 - 1
  return samples
}

/** Makes the loudest moment as loud as `peak`. */
export const scaledTo = (samples: Samples, peak: number): Samples => {
  let most = 0
  for (let i = 0; i < samples.length; i++) most = Math.max(most, Math.abs(samples[i]!))
  const factor = peak / Math.max(1e-9, most)
  for (let i = 0; i < samples.length; i++) samples[i]! *= factor
  return samples
}

/** Makes the whole of it as strong as `size`, the root of its mean square: a few high peaks among much silence count little. */
export const evenedTo = (samples: Samples, size: number): Samples => {
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i]! ** 2
  const factor = size / Math.sqrt(Math.max(1e-12, sum / samples.length))
  for (let i = 0; i < samples.length; i++) samples[i]! *= factor
  return samples
}

/**
 * Lets a sound begin and end in silence, over so many samples. That is part of the sound: whatever fades it from outside may
 * come late when the page is busy, and then it clicks.
 */
export const withEdges = (samples: Samples, begins: number, ends: number): Samples => {
  const last = samples.length - 1
  for (let i = 0; i < Math.min(begins, samples.length); i++) samples[i]! *= smoothstep(0, begins, i)
  for (let i = 0; i < Math.min(ends, samples.length); i++) samples[last - i]! *= smoothstep(0, ends, i)
  return samples
}

/** Strength of the harmonics in the buzz of a wing. */
const BUZZ = [1, 0.75, 0.5, 0.36, 0.2, 0.12, 0.07] as const
/** One turn of it, worked out once: read again and again it costs next to nothing. */
const TURN = Float32Array.from({ length: 1024 }, (_, i) => BUZZ.reduce((sum, size, n) => sum + size * Math.sin((2 * Math.PI * (n + 1) * i) / 1024), 0))
/** The buzz of a wing at a part of its turn, 0..1. */
export const buzzAt = (turn: number): number => TURN[Math.floor(turn * TURN.length)]!
