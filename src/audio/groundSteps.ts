import type { GroundKind } from '../world/underfoot'

/** One rush of noise under a sole. */
export interface Scuff {
  readonly filter: 'bandpass' | 'highpass' | 'lowpass'
  /** Every step is a little different: hertz. */
  readonly hertz: readonly [low: number, high: number]
  readonly q: number
  readonly seconds: number
  readonly level: number
  readonly attack: number
  readonly delay?: number
}

/** A step on soft ground: the dull weight of the body first, then what the sole rubs against. By the alphabet. */
export const GROUND_STEPS: Readonly<Record<GroundKind, readonly Scuff[]>> = {
  /** Trodden hard, with a few crumbs. */
  earth: [
    { filter: 'lowpass', hertz: [200, 280], q: 0.8, seconds: 0.11, level: 0.15, attack: 0.006 },
    { filter: 'bandpass', hertz: [900, 1300], q: 0.7, seconds: 0.08, level: 0.035, attack: 0.012, delay: 0.02 },
  ],
  /** Blades that bend and brush the boot, without a hard sound in it. */
  grass: [
    { filter: 'lowpass', hertz: [180, 250], q: 0.8, seconds: 0.12, level: 0.08, attack: 0.015 },
    { filter: 'bandpass', hertz: [2100, 3200], q: 0.5, seconds: 0.24, level: 0.045, attack: 0.07 },
    { filter: 'highpass', hertz: [4200, 5200], q: 0.4, seconds: 0.16, level: 0.012, attack: 0.05, delay: 0.06 },
  ],
  /** Hardly anything. */
  moss: [
    { filter: 'lowpass', hertz: [150, 210], q: 0.8, seconds: 0.16, level: 0.12, attack: 0.025 },
    { filter: 'bandpass', hertz: [600, 950], q: 0.7, seconds: 0.13, level: 0.022, attack: 0.04 },
  ],
  /** Grains that slide under the sole. */
  sand: [
    { filter: 'lowpass', hertz: [220, 300], q: 0.8, seconds: 0.1, level: 0.1, attack: 0.01 },
    { filter: 'bandpass', hertz: [1500, 2300], q: 0.8, seconds: 0.14, level: 0.06, attack: 0.02 },
    { filter: 'bandpass', hertz: [2600, 3600], q: 0.9, seconds: 0.09, level: 0.035, attack: 0.015, delay: 0.06 },
  ],
}
export const isGround = (surface: string): surface is GroundKind => surface in GROUND_STEPS
