import { lerp, smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import type { Colour } from './shells'

export const mix = (a: Colour, b: Colour, t: number): Colour => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3] ?? 0, b[3] ?? 0, t)]
export const shade = (a: Colour, k: number): Colour => [a[0] * k, a[1] * k, a[2] * k, a[3] ?? 0]
/** The first colour whose condition holds, else the last one. */
export const choose = (...options: readonly (readonly [boolean, Colour])[]): Colour => (options.find(([holds]) => holds) ?? options.at(-1)!)[1]
/** 1 between `lo` and `hi`, with soft edges. */
export const band = (lo: number, hi: number, edge: number, v: number): number => smoothstep(lo - edge, lo + edge, v) * (1 - smoothstep(hi - edge, hi + edge, v))
/** Slight patches of a coat, about 1. Single hairs are drawn by the shader. */
export const patchy = (x: number, y: number, z: number, scale: number, much = 0.07): number => 1 + much * noise2(x * 9 * scale + z * 7 * scale, y * 13 * scale)

export const EYE: Colour = [0.012, 0.008, 0.006, 1]
export const NOSE: Colour = [0.018, 0.016, 0.016, 0.7]
