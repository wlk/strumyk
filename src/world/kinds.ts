export type ItemKind = 'rock' | 'stick' | 'branch' | 'log' | 'shovel'

/** Number of different shapes of every kind. */
export const VARIANTS: Readonly<Record<ItemKind, number>> = { rock: 6, stick: 6, branch: 5, log: 6, shovel: 1 }

/** Hewn blocks follow the natural rocks in the list of shapes. Only walls are made of them. */
export const BLOCKS = 4

/** Logs lying about, from pieces a kick sends rolling to ones that hardly move: length and radii of both ends, metres. */
export const LOG_SIZES: readonly (readonly [length: number, thick: number, thin: number])[] = [
  [0.55, 0.075, 0.07], [0.95, 0.06, 0.05], [1.4, 0.09, 0.075], [1.9, 0.075, 0.05], [1.7, 0.14, 0.12], [2.6, 0.17, 0.13],
]
