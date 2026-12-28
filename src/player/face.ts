/** A colour as the light finds it: red, green and blue, 0..1. */
export type Tint = readonly [red: number, green: number, blue: number]

/**
 * Somebody's face. The shape belongs to it: `tools/build_heads.py` has the people in the same order as `FACES`.
 * `beard`, `brows`, `freckles` and `age` say how much there is of each, 0..1; `seed` where moles and spots are.
 */
export interface Face {
  readonly skin: Tint
  readonly hair: Tint
  readonly eyes: Tint
  readonly beard: number
  readonly brows: number
  readonly freckles: number
  readonly age: number
  readonly seed: number
}
export interface Wool { readonly hat: Tint; readonly scarf: Tint }

/** People as they are met in a forest. */
export const FACES: readonly Face[] = [
  { skin: [0.6, 0.4, 0.31], hair: [0.07, 0.045, 0.03], eyes: [0.17, 0.2, 0.16], beard: 0, brows: 0.3, freckles: 0.15, age: 0.1, seed: 1 },
  { skin: [0.15, 0.08, 0.053], hair: [0.02, 0.017, 0.015], eyes: [0.055, 0.03, 0.019], beard: 0.45, brows: 0.8, freckles: 0, age: 0, seed: 2 },
  { skin: [0.32, 0.185, 0.118], hair: [0.026, 0.019, 0.016], eyes: [0.075, 0.042, 0.025], beard: 0, brows: 0.45, freckles: 0.1, age: 0.1, seed: 3 },
  { skin: [0.56, 0.365, 0.265], hair: [0.3, 0.29, 0.275], eyes: [0.15, 0.16, 0.17], beard: 0.5, brows: 0.9, freckles: 0.1, age: 1, seed: 4 },
  { skin: [0.58, 0.395, 0.285], hair: [0.02, 0.016, 0.015], eyes: [0.06, 0.035, 0.022], beard: 0, brows: 0.3, freckles: 0, age: 0, seed: 5 },
  { skin: [0.6, 0.39, 0.3], hair: [0.16, 0.09, 0.045], eyes: [0.12, 0.18, 0.25], beard: 1, brows: 0.85, freckles: 0.1, age: 0.4, seed: 6 },
  { skin: [0.12, 0.064, 0.044], hair: [0.05, 0.047, 0.045], eyes: [0.05, 0.028, 0.018], beard: 0, brows: 0.35, freckles: 0, age: 0.6, seed: 7 },
  { skin: [0.5, 0.325, 0.22], hair: [0.024, 0.019, 0.017], eyes: [0.065, 0.037, 0.022], beard: 0.2, brows: 0.75, freckles: 0, age: 0.35, seed: 8 },
  { skin: [0.63, 0.415, 0.325], hair: [0.27, 0.11, 0.045], eyes: [0.14, 0.17, 0.12], beard: 0, brows: 0.25, freckles: 1, age: 0.7, seed: 9 },
  { skin: [0.42, 0.26, 0.17], hair: [0.03, 0.021, 0.016], eyes: [0.09, 0.05, 0.028], beard: 0.55, brows: 0.8, freckles: 0, age: 0.3, seed: 10 },
]
/** Hats and scarves of wool. The hats are as far apart as the jackets: they are seen over a wall or a bank, where a jacket is not. */
export const WOOL: readonly Wool[] = [
  { hat: [0.16, 0.06, 0.045], scarf: [0.2, 0.19, 0.16] },
  { hat: [0.045, 0.1, 0.15], scarf: [0.19, 0.125, 0.045] },
  { hat: [0.21, 0.14, 0.045], scarf: [0.075, 0.085, 0.095] },
  { hat: [0.2, 0.19, 0.17], scarf: [0.15, 0.05, 0.045] },
  { hat: [0.075, 0.11, 0.045], scarf: [0.17, 0.15, 0.12] },
]
