export type ItemKind = 'rock' | 'stick' | 'branch' | 'log' | 'shovel' | 'bark' | 'fungus' | 'moss'

/** What one can hit something with. Bark, fungi and moss are too soft, everything else is too big. */
export const isHard = (kind: ItemKind): kind is 'rock' | 'stick' => kind === 'rock' || kind === 'stick'

/** Number of different shapes of every kind. */
export const VARIANTS: Readonly<Record<ItemKind, number>> = { rock: 10, stick: 10, branch: 7, log: 10, shovel: 1, bark: 5, fungus: 4, moss: 3 }

/**
 * The first shapes of every kind. Things on slopes and in the stream only have these, and boulders and the logs of the
 * photos too: they hold each other and the water, and a round stone in place of an angular one lets a whole bank slide.
 */
export const OLD_SHAPES: Readonly<Record<ItemKind, number>> = { ...VARIANTS, rock: 6, stick: 6, branch: 5, log: 6 }

/** Hewn blocks follow the natural rocks in the list of shapes. Only walls are made of them. */
export const BLOCKS = 4

/** Logs lying about, from pieces a kick sends rolling to ones that hardly move: length and radii of both ends, metres. */
export const LOG_SIZES: readonly (readonly [length: number, thick: number, thin: number])[] = [
  [0.55, 0.075, 0.07], [0.95, 0.06, 0.05], [1.4, 0.09, 0.075], [1.9, 0.075, 0.05], [1.7, 0.14, 0.12], [2.6, 0.17, 0.13],
  // Firewood that somebody sawed and forgot, a long pole, and a short piece of a thick trunk.
  [0.42, 0.085, 0.08], [0.36, 0.11, 0.105], [2.9, 0.062, 0.042], [0.8, 0.135, 0.125],
]
/** Logs with a sawn face at both ends, by their number in the list above. All others are broken. */
export const SAWN: ReadonlySet<number> = new Set([6, 7, 9])
