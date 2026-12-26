import { smoothstep } from '../core/math'
import type { Random } from '../core/random'

/** Level at which a sound counts as gone: -60 dB. */
const GONE = 1e-3
const TONE_ATTACK = 0.15

export interface Tone {
  /** Pitch at the start and at the end, hertz. */
  readonly from: number
  readonly to: number
  readonly seconds: number
  readonly shape: 'sine' | 'triangle'
}

/** Quick rise, then fading away. */
const envelope = (t: number, attack: number, seconds: number): number =>
  t < attack ? smoothstep(0, attack, t) : GONE ** ((t - attack) / (seconds - attack))

const wave = (shape: Tone['shape'], turns: number): number =>
  shape === 'sine' ? Math.sin(turns * 2 * Math.PI) : 1 - 4 * Math.abs(((turns + 0.75) % 1) - 0.5)

/*
 * The fading is part of the samples. Written as a timetable for the audio clock instead, the start is often
 * over before the browser gets to it (up to 60 ms in Firefox), and every short sound begins with a click.
 */

export const toneGrain = (rate: number, { from, to, seconds, shape }: Tone): Float32Array<ArrayBuffer> => {
  const samples = new Float32Array(Math.round(rate * seconds))
  let turns = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate
    samples[i] = wave(shape, turns) * envelope(t, seconds * TONE_ATTACK, seconds)
    turns += (from * (to / from) ** (t / seconds)) / rate
  }
  return samples
}

export const noiseGrain = (rate: number, seconds: number, attack: number, random: Random): Float32Array<ArrayBuffer> => {
  const samples = new Float32Array(Math.round(rate * seconds))
  for (let i = 0; i < samples.length; i++) samples[i] = (random() * 2 - 1) * envelope(i / rate, attack, seconds)
  return samples
}
