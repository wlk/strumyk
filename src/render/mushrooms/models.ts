import type { Rgb } from '../../config/environment'
import type { MushroomKind } from '../../config/mushrooms'
import { clamp, lerp, normalize, smoothstep, vec3, type Vec3 } from '../../core/math'
import { between, createRandom, type Random } from '../../core/random'
import type { Mushroom } from '../../world/mushrooms'
import { capSheets, dome, gills, skirtSheet, stemSheet, type CapColours, type CapForm, type StemColours } from './forms'
import { frameAt, inFrame, mix, PART, type Frame, type Sheet } from './sheets'

/*
 * Measures are those of real ones, in metres. Colours are linear. Every mushroom draws its own numbers from its seed.
 */

/** `size` 1 is an ordinary grown one. */
type Model = (out: Vec3, size: number, random: Random) => readonly Sheet[]

/** Corners around large and small caps: large ones are looked at from nearby. */
const SIDES = { large: 28, middle: 22, small: 22, stem: 12, thin: 7 } as const

/** No two have exactly the same colour. */
const tinted = <T extends object>(colours: T, random: Random): T => {
  const [bright, warm] = [between(random, 0.82, 1.18), between(random, 0.94, 1.06)]
  const tint = (value: unknown): unknown => (Array.isArray(value) && value.length === 3 ? [value[0] * bright * warm, value[1] * bright, (value[2] * bright) / warm] : value)
  return Object.fromEntries(Object.entries(colours).map(([key, value]) => [key, tint(value)])) as T
}

/** Thick and sturdy: chestnut brown cap over yellowish pores, pale stem that is thicker below. */
const pennyBun: Model = (out, size, random) => {
  const radius = 0.062 * size * between(random, 0.85, 1.15)
  const [tip, foot] = [radius * 0.3, radius * between(random, 0.46, 0.6)]
  const stem = stemSheet(out, { height: 0.085 * size * between(random, 0.85, 1.2), root: 0.05, radius: (t) => lerp(foot, tip, smoothstep(0, 0.95, t)), sides: SIDES.stem + 4 },
    tinted<StemColours>({ foot: [0.42, 0.31, 0.18], tip: [0.58, 0.46, 0.3] }, random), random)
  const [inner, crown] = [tip / radius, between(random, 0.55, 0.72)]
  const form: CapForm = { radius, inner, wave: 0.035, sides: SIDES.large, rows: [10, 5], top: dome({ edge: 0, crown, round: 2.4, full: 0.55 }), under: (r) => -0.15 * Math.sin(Math.PI * clamp((1 - r) / (1 - inner), 0, 1)) ** 0.6 }
  return [stem.sheet, ...capSheets(stem.cap, form, tinted<CapColours>({ middle: [0.17, 0.066, 0.022], body: [0.21, 0.09, 0.032], edge: [0.42, 0.24, 0.11], under: [0.6, 0.52, 0.27] }, random), random)]
}

/** Scarlet with white warts, closed like an egg when young and flat when old. White stem with a skirt and a warty bulb. */
const flyAgaric: Model = (out, size, random) => {
  const age = clamp((size - 0.6) / 0.5 + between(random, -0.2, 0.2), 0, 1)
  const radius = lerp(0.032, 0.066, age) * between(random, 0.9, 1.12)
  const height = lerp(0.07, 0.145, age) * between(random, 0.9, 1.1)
  const thin = radius * lerp(0.3, 0.16, age)
  const white: Rgb = [0.72, 0.69, 0.6]
  const bulb = (t: number): number => thin * (1 + 1.1 * Math.exp(-((t / 0.13) ** 2)) + 0.12 * Math.sin(t * 60) * Math.exp(-t * 9))
  const stem = stemSheet(out, { height, root: 0.04, radius: bulb, sides: SIDES.stem, rows: 9 }, { foot: [0.55, 0.49, 0.37], tip: white, turns: [0, 0.3] }, random)
  const edge = lerp(-0.6, 0.02, age)
  const form: CapForm = { radius, inner: thin / radius, wave: 0.03 + age * 0.03, sides: SIDES.large, rows: [10, 4], top: dome({ edge, crown: lerp(0.52, 0.27, age), round: 2.3, full: lerp(0.5, 0.75, age) }), under: gills(edge, thin / radius, 0, lerp(2.4, 1.1, age)) }
  const skirt = skirtSheet(stem.along(0.76), thin * 0.95, thin * 2.3, thin * 1.7, white, SIDES.stem + 4, random)
  const caps = capSheets(stem.cap, form, tinted<CapColours>({ middle: [0.5, 0.02, 0.008], body: [0.56, 0.028, 0.009], edge: [0.62, 0.062, 0.012], under: [0.72, 0.69, 0.58] }, random), random)
  return [stem.sheet, ...(age > 0.35 ? [skirt] : []), ...caps]
}

/** Egg yellow, a funnel with a wavy edge. The ridges below run down on the stem, so there is no border between both. */
const chanterelle: Model = (out, size, random) => {
  const radius = 0.03 * size * between(random, 0.75, 1.3)
  const [tip, runs] = [radius * 0.34, 0.75]
  const yellow = tinted<CapColours>({ middle: [0.56, 0.205, 0.014], body: [0.66, 0.26, 0.018], edge: [0.72, 0.33, 0.034], under: [0.66, 0.3, 0.04] }, random)
  const stem = stemSheet(out, { height: 0.034 * size * between(random, 0.8, 1.2), root: 0.03, radius: (t) => lerp(tip * 0.72, tip, t), sides: SIDES.stem }, { foot: [0.62, 0.4, 0.12], tip: yellow.under }, random)
  const form: CapForm = {
    radius, inner: tip / radius, wave: 0.17, sides: SIDES.large, rows: [9, 6],
    top: (r) => runs + 0.02 + 0.32 * r ** 1.5 - 0.16 * r ** 9, under: (r) => runs * Math.max(0, (r - tip / radius) / (1 - tip / radius)) ** 0.62 + 0.18 * r ** 4, light: (r) => lerp(0.6, 1, r),
  }
  return [stem.sheet, ...capSheets(stem.cap, form, yellow, random)]
}

/** Ash grey, flat with a shallow dip, pale gills. */
const cloudedFunnel: Model = (out, size, random) => {
  const radius = 0.056 * size * between(random, 0.8, 1.25)
  const [tip, foot] = [radius * 0.21, radius * 0.31]
  const stem = stemSheet(out, { height: 0.07 * size * between(random, 0.85, 1.2), root: 0.045, radius: (t) => lerp(foot, tip, smoothstep(0, 0.7, t)), sides: SIDES.stem }, { foot: [0.46, 0.41, 0.33], tip: [0.55, 0.5, 0.41] }, random)
  const edge = between(random, -0.06, 0.1)
  const form: CapForm = { radius, inner: tip / radius, wave: 0.07, sides: SIDES.large, rows: [9, 4], top: dome({ edge, crown: edge + 0.2, round: 3, full: 0.6, dip: between(random, 0.02, 0.14) }), under: gills(edge, tip / radius, 0.14, 0.8) }
  return [stem.sheet, ...capSheets(stem.cap, form, tinted<CapColours>({ middle: [0.095, 0.08, 0.064], body: [0.17, 0.15, 0.125], edge: [0.26, 0.235, 0.2], under: [0.5, 0.43, 0.32] }, random), random)]
}

/** Tufts of slender ones: honey brown, darker in the middle, a woolly ring below the cap. */
const honeyFungus: Model = (out, size, random) => {
  const radius = 0.023 * size * between(random, 0.75, 1.3)
  const thin = 0.0042 * size
  const stem = stemSheet(out, { height: 0.075 * size * between(random, 0.85, 1.25), root: 0.04, radius: (t) => thin * lerp(1.35, 1, t), sides: SIDES.thin, rows: 5 },
    tinted<StemColours>({ foot: [0.13, 0.066, 0.028], tip: [0.5, 0.35, 0.19], turns: [0.1, 0.85] }, random), random)
  const edge = lerp(-0.42, 0.02, smoothstep(0.015, 0.027, radius))
  const form: CapForm = { radius, inner: thin / radius, wave: 0.05, sides: SIDES.small, rows: [6, 3], top: dome({ edge, crown: 0.34, round: 1.9, full: 0.75 }), under: gills(edge, thin / radius, 0.05) }
  const ring = skirtSheet(stem.along(0.82), thin, thin * 2.1, thin * 0.6, [0.6, 0.5, 0.3], SIDES.thin, random)
  return [stem.sheet, ring, ...capSheets(stem.cap, form, tinted<CapColours>({ middle: [0.17, 0.07, 0.02], body: [0.38, 0.19, 0.055], edge: [0.5, 0.31, 0.12], under: [0.58, 0.45, 0.27] }, random), random)]
}

/** Shining orange, even in the snow. The stem is like dark velvet. */
const velvetShank: Model = (out, size, random) => {
  const radius = 0.02 * size * between(random, 0.7, 1.35)
  const thin = 0.0032 * size
  const stem = stemSheet(out, { height: 0.042 * size * between(random, 0.8, 1.25), root: 0.015, radius: () => thin, sides: SIDES.thin, rows: 5 },
    { foot: [0.035, 0.016, 0.009], tip: [0.5, 0.26, 0.06], turns: [0.35, 0.95] }, random)
  const edge = lerp(-0.35, 0, smoothstep(0.012, 0.022, radius))
  const form: CapForm = { radius, inner: thin / radius, wave: 0.09, sides: SIDES.small, rows: [6, 3], top: dome({ edge, crown: 0.26, round: 2.2, full: 0.65 }), under: gills(edge, thin / radius) }
  return [stem.sheet, ...capSheets(stem.cap, form, tinted<CapColours>({ middle: [0.4, 0.105, 0.012], body: [0.66, 0.25, 0.03], edge: [0.75, 0.42, 0.1], under: [0.66, 0.5, 0.27] }, random), random)]
}

/** Cells for the pits of a morel: how deep a place is between the ribs, 0..1. They close around the head. */
const pits = (random: Random, columns: number, rows: number): ((turn: number, high: number) => number) => {
  const jitter = Array.from({ length: columns * rows }, () => [between(random, 0.15, 0.85), between(random, 0.15, 0.85)] as const)
  return (turn, high) => {
    const [u, v] = [turn * columns, high * rows]
    let [first, second] = [Infinity, Infinity]
    for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) for (let k = Math.max(0, Math.floor(v) - 1); k <= Math.min(rows - 1, Math.floor(v) + 1); k++) {
      const [a, b] = jitter[(((i % columns) + columns) % columns) * rows + k]!
      const away = Math.hypot(i + a - u, (k + b - v) * 0.8)
      if (away < first) [first, second] = [away, first]
      else if (away < second) second = away
    }
    return smoothstep(0.04, 0.42, second - first)
  }
}

/** A hollow honeycomb on a pale stem. */
const morel: Model = (out, size, random) => {
  const [radius, high] = [0.023 * size * between(random, 0.85, 1.15), 0.062 * size * between(random, 0.85, 1.25)]
  const stem = stemSheet(out, { height: 0.04 * size * between(random, 0.8, 1.2), root: 0.03, radius: (t) => radius * lerp(0.62, 0.5, t), sides: SIDES.stem }, { foot: [0.5, 0.41, 0.27], tip: [0.6, 0.52, 0.37] }, random)
  const pit = pits(random, 8, 6)
  const colours = tinted<{ readonly rib: Rgb; readonly pit: Rgb }>({ rib: [0.46, 0.32, 0.15], pit: [0.115, 0.066, 0.03] }, random)
  /** Radius of the head: widest in the lower third, blunt at the top. */
  const wide = (t: number): number => radius * (t < 0.32 ? Math.sqrt(1 - 0.7 * ((0.32 - t) / 0.32) ** 2) : Math.sqrt(Math.max(0, 1 - ((t - 0.32) / 0.68) ** 2.2)))
  const head: Sheet = {
    part: PART.top, rows: 26, sides: 40,
    at: (row) => (turn) => inFrame(stem.cap, turn, wide(1 - row) * (1 - 0.24 * pit(turn, 1 - row)), high * (1 - row) - radius * 0.12),
    colour: (row) => (turn) => mix(colours.rib, colours.pit, pit(turn, 1 - row)),
    spot: (row, turn) => [Math.cos(turn * Math.PI * 2) * row, Math.sin(turn * Math.PI * 2) * row],
    light: (row) => (turn) => lerp(1, 0.5, pit(turn, 1 - row)) * lerp(1, 0.7, row),
  }
  return [stem.sheet, head]
}

/** Scarlet bowls, pale outside. */
const elfCup: Model = (out, size, random) => {
  const radius = 0.021 * size * between(random, 0.6, 1.3)
  const tip = radius * 0.2
  const stem = stemSheet(out, { height: radius * 0.6, root: 0.012, radius: () => tip, sides: SIDES.thin, rows: 2 }, { foot: [0.5, 0.36, 0.28], tip: [0.6, 0.4, 0.32] }, random)
  const deep = between(random, 0.45, 0.8)
  const form: CapForm = { radius, inner: tip / radius, wave: 0.1, sides: SIDES.middle, rows: [7, 5], top: (r) => 0.06 + deep * r ** 2.3, under: (r) => (deep + 0.06) * Math.max(0, (r - 0.2) / 0.8) ** 1.7, light: (r) => lerp(0.35, 1, r ** 1.6) }
  return [stem.sheet, ...capSheets(stem.cap, form, tinted<CapColours>({ middle: [0.42, 0.008, 0.008], body: [0.55, 0.013, 0.01], edge: [0.62, 0.05, 0.035], under: [0.58, 0.32, 0.25] }, random), random)]
}

/** Level, and turned away from the wood. */
const shelf = (out: Vec3, forward: number, droop: number, random: Random): Frame => {
  const ahead = normalize(vec3(out.x + between(random, -0.2, 0.2), 0, out.z + between(random, -0.2, 0.2)))
  const up = normalize(vec3(ahead.x * droop + between(random, -0.08, 0.08), 1, ahead.z * droop + between(random, -0.08, 0.08)))
  return frameAt(vec3(ahead.x * forward, 0, ahead.z * forward), up, ahead)
}
/** Wide in front, short toward the wood. */
const sideways = (back: number, round: number) => (turn: number): number => lerp(back, 1, ((1 + Math.cos(turn * Math.PI * 2)) / 2) ** round)

/** Shells above one another, grey to brown, with pale gills that run down to the wood. */
const oysterMushroom: Model = (out, size, random) => {
  const radius = 0.082 * size * between(random, 0.75, 1.2)
  const [inner, edge] = [0.14, between(random, -0.2, -0.06)]
  const form: CapForm = { radius, inner, wave: 0.08, reach: sideways(0.22, 0.75), sides: SIDES.large, rows: [9, 5], top: dome({ edge, crown: 0.12, round: 2.4, full: 0.65 }), under: gills(edge, inner, 0.34, 0.55) }
  return capSheets(shelf(out, radius * 0.08, 0.12, random), form, tinted<CapColours>({ middle: [0.085, 0.066, 0.052], body: [0.155, 0.12, 0.092], edge: [0.25, 0.2, 0.15], under: [0.56, 0.49, 0.36] }, random), random)
}

/** Hard grey hoofs, one ring for each year, with a cream-coloured rim: after the ones on the fallen beech in the photos. */
const tinderFungus: Model = (out, size, random) => {
  const radius = 0.105 * size * between(random, 0.7, 1.25)
  const [years, high] = [Math.round(between(random, 3, 5)), between(random, 0.52, 0.95)]
  const crown = dome({ edge: 0.05, crown: high, round: 1.9, full: 0.85 })
  const form: CapForm = {
    radius, inner: 0.12, wave: 0.075, reach: sideways(0.45, 0.6), sides: SIDES.large, rows: [22, 3],
    // Each year sits on the one before like a lower, wider ring.
    top: (r) => crown(r) + 0.055 * Math.sin(r * years * Math.PI * 2) * smoothstep(0.1, 0.4, r) * (1 - smoothstep(0.9, 1, r)),
    under: (r) => 0.05 * smoothstep(0.9, 1, r) - 0.03 * (1 - smoothstep(0.82, 0.97, r)),
  }
  return capSheets(shelf(out, radius * 0.16, -0.04, random), form, tinted<CapColours>({ middle: [0.12, 0.116, 0.112], body: [0.175, 0.17, 0.165], edge: [0.23, 0.2, 0.165], under: [0.36, 0.265, 0.16] }, random), random)
}

export const MODELS: Readonly<Record<MushroomKind, Model>> = {
  elfCup, morel, chanterelle, pennyBun, flyAgaric, honeyFungus, cloudedFunnel, oysterMushroom, velvetShank, tinderFungus,
}

/** The skins of one mushroom, around the place where it comes out. */
export const sheetsOf = ({ kind, out, size, seed }: Pick<Mushroom, 'kind' | 'out' | 'size' | 'seed'>): readonly Sheet[] => MODELS[kind](out, size, createRandom(seed))
