/** A colour as the light finds it: red, green and blue, 0..1. */
export type Tint = readonly [red: number, green: number, blue: number]

export interface Face { readonly skin: Tint; readonly hair: Tint; readonly eyes: Tint }
export interface Wool { readonly hat: Tint; readonly scarf: Tint }

/** People as they are met in a forest. */
export const FACES: readonly Face[] = [
  { skin: [0.6, 0.4, 0.31], hair: [0.07, 0.045, 0.03], eyes: [0.17, 0.2, 0.16] },
  { skin: [0.21, 0.115, 0.075], hair: [0.022, 0.018, 0.016], eyes: [0.06, 0.033, 0.02] },
  { skin: [0.63, 0.43, 0.34], hair: [0.27, 0.18, 0.09], eyes: [0.13, 0.19, 0.26] },
  { skin: [0.42, 0.26, 0.17], hair: [0.03, 0.021, 0.016], eyes: [0.09, 0.05, 0.028] },
  { skin: [0.62, 0.4, 0.31], hair: [0.2, 0.075, 0.03], eyes: [0.14, 0.17, 0.12] },
  { skin: [0.12, 0.064, 0.044], hair: [0.02, 0.017, 0.015], eyes: [0.05, 0.028, 0.018] },
  { skin: [0.55, 0.36, 0.26], hair: [0.21, 0.2, 0.19], eyes: [0.15, 0.16, 0.17] },
]
/** Hats and scarves of wool. The hats are as far apart as the jackets: they are seen over a wall or a bank, where a jacket is not. */
export const WOOL: readonly Wool[] = [
  { hat: [0.16, 0.06, 0.045], scarf: [0.2, 0.19, 0.16] },
  { hat: [0.045, 0.1, 0.15], scarf: [0.19, 0.125, 0.045] },
  { hat: [0.21, 0.14, 0.045], scarf: [0.075, 0.085, 0.095] },
  { hat: [0.2, 0.19, 0.17], scarf: [0.15, 0.05, 0.045] },
  { hat: [0.075, 0.11, 0.045], scarf: [0.17, 0.15, 0.12] },
]
