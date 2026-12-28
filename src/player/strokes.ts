import { clamp01, smoothstep } from '../core/math'

/**
 * The shovel in a stroke. `side`: 0 above the spot, 1 beside the body where the bag is. The others tell how it is held above the spot:
 * the tip of the blade beyond it and above it, how steep the handle stands at least, and how far the blade is turned over, to the
 * right as somebody sees it who holds it. Metres and radians. `gives`: close to the feet there is no room for a blade that is held up,
 * then it goes ahead with 1 and stays with 0. `along`: with 1 the right forearm goes on in the direction of the handle, or no fist could
 * turn it over. With 0 the elbow is below, where it has more force.
 */
export interface Blade {
  readonly side: number
  readonly beyond: number
  readonly up: number
  readonly angle: number
  readonly roll: number
  readonly gives: number
  readonly along: number
}

/** One place that the blade goes through, and the part of the stroke after which it is there. */
interface Key { readonly at: number; readonly blade: Blade }
export type Action = 'dig' | 'heap'

/**
 * The way of the blade. Somebody who digs drives it into the ground with their weight, levers, so that the soil breaks loose, lifts
 * it, and tosses it back beside the body. Somebody who heaps comes from there with a loaded blade, slows down over the spot,
 * turns the handle, gives it a small shake, and goes back. The first key is wherever the blade is when the stroke begins.
 */
const WAYS: Readonly<Record<Action, readonly Key[]>> = {
  dig: [
    { at: 0.29, blade: { side: 0, beyond: -0.1, up: 0.15, angle: 0.56, roll: 0, gives: 0, along: 0 } },
    { at: 0.42, blade: { side: 0, beyond: 0, up: -0.17, angle: 0.88, roll: 0, gives: 0, along: 0 } },
    { at: 0.53, blade: { side: 0, beyond: -0.03, up: -0.08, angle: 0.5, roll: 0, gives: 0, along: 0 } },
    { at: 0.64, blade: { side: 0.08, beyond: -0.06, up: 0.16, angle: 0.32, roll: 0, gives: 0.3, along: 0 } },
    { at: 0.87, blade: { side: 0.6, beyond: -0.05, up: 0.32, angle: 0.3, roll: 0, gives: 0.6, along: 1 } },
    { at: 1, blade: { side: 0.57, beyond: -0.05, up: 0.28, angle: 0.32, roll: 0, gives: 0.6, along: 1 } },
  ],
  heap: [
    { at: 0.05, blade: { side: 1, beyond: 0, up: 0.34, angle: 0.36, roll: 0, gives: 1, along: 1 } },
    { at: 0.45, blade: { side: 0, beyond: 0.13, up: 0.32, angle: 0.4, roll: 0.35, gives: 1, along: 1 } },
    { at: 0.6, blade: { side: 0, beyond: 0.14, up: 0.25, angle: 0.44, roll: 1.7, gives: 1, along: 1 } },
    { at: 0.65, blade: { side: 0, beyond: 0.14, up: 0.22, angle: 0.45, roll: 1.75, gives: 1, along: 1 } },
    { at: 0.7, blade: { side: 0.02, beyond: 0.13, up: 0.27, angle: 0.44, roll: 1.65, gives: 1, along: 1 } },
    { at: 1, blade: { side: 0.95, beyond: 0, up: 0.32, angle: 0.36, roll: 0, gives: 1, along: 1 } },
  ],
}
/** The part of a stroke after which a blade that digs is as deep in the ground as it gets, and the soil from one that heaps has fallen down. */
export const LANDS: Readonly<Record<Action, number>> = { dig: 0.42, heap: 0.7 }
/** Soil breaks loose when the blade is in it, and is tossed into the bag. Or it comes out of the bag, and slides off when the blade is turned. Parts of the stroke. */
const LOADED = { dig: { off: [0.82, 0.91] }, heap: { on: [0, 0.07], off: [0.51, 0.63] } } as const

/** The part of a stroke for which soil falls from a blade that heaps. */
export const FALLS = LANDS.heap - LOADED.heap.off[0]

/** Where the blade is after a stroke, and before the first one. */
export const restOf = (action: Action): Blade => WAYS[action].at(-1)!.blade
/** For the way from the side of the body to the spot, or back, a blade needs this long, seconds. */
const SWING_SECONDS = 0.45
/** Seconds that are missing at the beginning of a stroke to get the blade from where it is to the first place on its way. `long`: those of a whole stroke. */
export const waitFor = (action: Action, from: Blade, long: number): number => {
  const { at, blade } = WAYS[action][0]!
  return Math.max(0, Math.abs(blade.side - from.side) * SWING_SECONDS - at * long)
}

/** How fast something changes at a key: not at all where it turns round or stops, and between the two speeds before and after it otherwise. */
const speedAt = (before: Key | undefined, key: Key, after: Key | undefined, part: keyof Blade): number => {
  if (!before || !after) return 0
  const [came, goes] = [(key.blade[part] - before.blade[part]) / (key.at - before.at), (after.blade[part] - key.blade[part]) / (after.at - key.at)]
  return came * goes <= 0 ? 0 : (2 * came * goes) / (came + goes)
}
/** Through all keys without a stop or a corner, and never beyond them. */
const between = (keys: readonly Key[], phase: number, part: keyof Blade): number => {
  const next = Math.max(1, keys.findIndex(({ at }) => at >= phase))
  const [from, to] = [keys[next - 1]!, keys[next]!]
  const [long, a, b] = [to.at - from.at, from.blade[part], to.blade[part]]
  const t = clamp01((phase - from.at) / long)
  const [u, v] = [speedAt(keys[next - 2], from, to, part) * long, speedAt(from, to, keys[next + 1], part) * long]
  return a + t * (u + t * (3 * (b - a) - 2 * u - v + t * (2 * (a - b) + u + v)))
}
/** The blade in the middle of a stroke. It was at `from` when it was `since`, both parts of the stroke: below 0 while the body is still on its way down. */
export const bladeAt = (action: Action, from: Blade, since: number, phase: number): Blade => {
  const keys = [{ at: since, blade: from }, ...WAYS[action]]
  const now = (part: keyof Blade): number => between(keys, phase, part)
  return { side: now('side'), beyond: now('beyond'), up: now('up'), angle: now('angle'), roll: now('roll'), gives: now('gives'), along: now('along') }
}

/** 0..1: how much of a load lies on the blade. */
export const soilAt = (action: Action, phase: number): number => {
  if (action === 'dig') return phase < LANDS.dig ? 0 : 1 - smoothstep(...LOADED.dig.off, phase)
  return smoothstep(...LOADED.heap.on, phase) * (1 - smoothstep(...LOADED.heap.off, phase))
}
