import { clamp01, smoothstep } from '../core/math'

/** Current that tears away even what stones and wood hold, m/s, and how much lower the soil gets with each m/s above it, metres per second. */
const TORN = { speed: 0.55, rate: 0.035 } as const
/**
 * Soil that lies in the water without anything that holds it goes soft and drifts off. Metres per second: `still` in water that
 * hardly moves, and `perSpeed` more for each m/s. A shovelful is gone after a minute in the stream, and after some three in a pond.
 */
const LOOSE = { still: 0.0008, perSpeed: 0.006 } as const
/** A layer of this thickness has settled for good where the water stands, and fast water leaves nothing of it, metres. Up to `heap` above it the soil goes faster and faster. */
const SETTLED = { layer: 0.03, heap: 0.04 } as const

/** How fast heaped soil under water gets lower, metres per second. `thickness`: above the original ground. */
export const lossRate = (speed: number, thickness: number, isHeld: boolean): number => {
  const torn = Math.max(0, speed - TORN.speed) * TORN.rate
  if (isHeld) return torn
  const layer = SETTLED.layer * clamp01(1 - speed / TORN.speed)
  return torn + (LOOSE.still + LOOSE.perSpeed * Math.min(speed, TORN.speed)) * smoothstep(layer, layer + SETTLED.heap, thickness)
}
