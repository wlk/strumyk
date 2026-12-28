import { clamp, lerp, smoothstep } from '../core/math'
import type { Pace } from './player'
import type { Side } from './skeleton'

/** What everybody sees on a walker. */
export interface Dirt {
  /** Mud on the boots and on the trousers, 0..1. */
  readonly boots: number
  readonly trousers: number
  /** The cloth is wet up to here, metres above the soles. */
  readonly soaked: number
}
/** `soles`: mud below each boot, 0..1. The next prints are made of it. */
export interface Worn extends Dirt { readonly soles: Readonly<Record<Side, number>> }

/** What a boot comes down on: how much mud there is for it to take up, 0..1, and what takes mud off it. */
export interface Under { readonly mud: number; readonly wipes: 'snow' | 'hard' | 'soft' }
/** Water around the feet: metres deep, how fast the walker and the water move, m/s, and how brown it is, 0..1. `rain` is that on their clothes, 0..1. */
export interface Rinse { readonly depth: number; readonly speed: number; readonly flow: number; readonly murk: number; readonly rain: number }

/** Boots begin as they are after a walk through a wet forest: neither new nor just out of a bog. */
export const WALKED: Worn = { soles: { left: 0, right: 0 }, boots: 0.35, trousers: 0.35, soaked: 0 }

/** With every step boots and trousers come so much closer to the mud they step into. Whoever runs throws it up behind them. */
const TAKES: { readonly sole: number; readonly boots: number; readonly trousers: Readonly<Record<Pace, number>> } =
  { sole: 0.7, boots: 0.24, trousers: { quiet: 0.01, walk: 0.02, run: 0.12 } }
/** The share of its mud that a sole leaves in a print, and that comes off the rest of the boot. */
const WIPES: Readonly<Record<Under['wipes'], { readonly sole: number; readonly boots: number }>> =
  { snow: { sole: 0.3, boots: 0.02 }, hard: { sole: 0.22, boots: 0 }, soft: { sole: 0.3, boots: 0.004 } }
/**
 * How fast water takes the mud off, as a share per second: when all is still, and more for every m/s of the walker and of the
 * water. It gets to boots and trousers between these depths, metres: the stream is shallow, and whoever walks throws it over the boots.
 */
const RINSES = { still: 0.06, walking: 0.35, flowing: 0.4, boots: [0.01, 0.07], trousers: [0.25, 0.55] } as const
/** Heavy rain does it much more slowly. */
const RAIN = 0.004
/** Water that stands leaves boots so brown, as a share of its own mud. Faster than this, m/s, it carries the mud away. */
const STANDING = { stains: 0.5, until: [0.02, 0.1] } as const
/** Cloth dries from above, m/s, and nobody wades deeper than this, metres. */
const DRIES = 0.003
const DEEPEST = 1
/** A splash of full strength wets the trousers so high, metres, and takes them so far toward the mud in it. */
const SPLASH = { height: 0.5, spots: 0.45 } as const

/** How much mud the boot leaves where it comes down now, 0..1. On ground that is muddier than the boot nobody sees it. */
export const printed = ({ soles }: Worn, side: Side, { mud }: Under): number => Math.max(0, soles[side] - mud)

/** A boot has come down. */
export const trodden = (worn: Worn, side: Side, { mud, wipes }: Under, pace: Pace): Worn => {
  const { soles, boots, trousers } = worn
  const { [side]: sole } = soles
  return {
    ...worn,
    soles: { ...soles, [side]: lerp(sole, mud, mud > sole ? TAKES.sole : WIPES[wipes].sole) },
    boots: lerp(boots, mud, mud > boots ? TAKES.boots : WIPES[wipes].boots),
    trousers: mud > trousers ? lerp(trousers, mud, TAKES.trousers[pace]) : trousers,
  }
}

/** Time passes: water and rain rinse, and what is above the water dries. */
export const washed = (worn: Worn, { depth, speed, flow, murk, rain }: Rinse, dt: number): Worn => {
  if (depth <= 0 && rain === 0 && worn.soaked === 0) return worn
  const { soles, boots, trousers, soaked } = worn
  const [atBoots, atTrousers] = [smoothstep(...RINSES.boots, depth), smoothstep(...RINSES.trousers, depth)]
  const rate = RINSES.still + RINSES.walking * speed + RINSES.flowing * flow
  const stays = murk * STANDING.stains * (1 - smoothstep(...STANDING.until, flow))
  const rinsed = (mud: number, reached: number): number => {
    const inWater = lerp(mud, stays, 1 - Math.exp(-rate * reached * dt))
    return inWater * Math.exp(-RAIN * rain * dt)
  }
  return {
    soles: { left: rinsed(soles.left, atBoots), right: rinsed(soles.right, atBoots) }, boots: rinsed(boots, atBoots), trousers: rinsed(trousers, atTrousers),
    soaked: clamp(Math.max(depth, soaked - DRIES * (1 - rain) * dt), 0, DEEPEST),
  }
}

/** Water flies up around the legs: how much of it, 0..1, and how brown it is. */
export const splashed = (worn: Worn, { strength, murk }: { readonly strength: number; readonly murk: number }): Worn => ({
  ...worn, trousers: lerp(worn.trousers, Math.max(worn.trousers, murk), strength * SPLASH.spots), soaked: Math.max(worn.soaked, strength * SPLASH.height),
})
