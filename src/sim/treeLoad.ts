import { clamp01, ease, lerp } from '../core/math'
import type { EnvironmentState } from '../config/environment'

/** Water and snow held by one tree, each 0..1. */
export interface TreeLoad { readonly wet: number; readonly snow: number }
export const DRY: TreeLoad = Object.freeze({ wet: 0, snow: 0 })

export interface LoadClimate extends Pick<EnvironmentState, 'treeWetTarget' | 'treeSnowTarget' | 'rainRate' | 'snowRate'> {
  /** True for a few seconds after season or weather changed: trees jump to the new look. */
  readonly settling: boolean
}

const SETTLE_RATE = 0.7
const RAIN_REFILL = 0.06
const SNOW_REFILL = 0.03
/** Fog keeps condensing on twigs. */
const DEW_REFILL = 0.012
const DRYING = 0.05
const THAW = 0.07

/** How fast rain and mist make twigs wet again, per second. */
export const refillRate = ({ rainRate }: Pick<EnvironmentState, 'rainRate'>): number => rainRate * RAIN_REFILL + DEW_REFILL

const move = (value: number, target: number, up: number, down: number, dt: number): number =>
  clamp01(lerp(value, target, ease(target > value ? up : down, dt)))

export const updateLoad = (load: TreeLoad, climate: LoadClimate, dt: number): TreeLoad => {
  const { settling, snowRate } = climate
  return {
    wet: move(load.wet, climate.treeWetTarget, settling ? SETTLE_RATE : refillRate(climate), settling ? SETTLE_RATE : DRYING, dt),
    snow: move(load.snow, climate.treeSnowTarget, settling ? SETTLE_RATE : snowRate * SNOW_REFILL, settling ? SETTLE_RATE : THAW, dt),
  }
}

export interface ShakeResult { readonly load: TreeLoad; readonly drops: number; readonly snow: number }

/** A shake of strength 1 throws off a bit more than half of what the tree holds. */
export const shakeLoad = (load: TreeLoad, strength: number): ShakeResult => {
  const share = clamp01(strength * 0.6)
  const drops = load.wet * share
  const snow = load.snow * share
  return { load: { wet: load.wet - drops, snow: load.snow - snow }, drops, snow }
}
