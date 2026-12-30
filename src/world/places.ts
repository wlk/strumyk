import { smoothstep } from '../core/math'

/** What makes a stretch of the stream look the way it does. */
export interface Character {
  /** 1: steep slopes close to the water, sandy bed (location 1). 0: open floodplain (location 2). */
  readonly ravine: number
  /** 1: rock walls close in from both sides. */
  readonly gorge: number
  /** 1: hills stay away from the water, the view is wide. */
  readonly open: number
  /** Fall of the bed, metres per metre. */
  readonly slope: number
  /** Added to the half width of the water, metres. */
  readonly wider: number
  /** Added to the height of the banks, metres. */
  readonly banks: number
  /** Trees compared to ordinary forest. */
  readonly trees: number
  /** 1: tall grass and flowers instead of leaf litter plants. */
  readonly meadow: number
  /** Wet, mossy ground with ferns. */
  readonly fen: number
}

const RAVINE: Character = { ravine: 1, gorge: 0, open: 0, slope: 0.022, wider: 0, banks: 0, trees: 1, meadow: 0, fen: 0 }
const PLAIN: Character = { ravine: 0, gorge: 0, open: 0, slope: 0.008, wider: 0, banks: 0, trees: 1, meadow: 0, fen: 0 }
const GORGE: Character = { ...RAVINE, gorge: 1, slope: 0.03, wider: -0.14, banks: 0.25 }
const FEN: Character = { ...PLAIN, slope: 0.012, wider: -0.42, banks: -0.05, trees: 0.8, fen: 1 }

/** Where the walk begins: on the left bank at location 1, where the first photo was taken. */
export const START = { x: 9.3, distance: -2.45, yaw: -1.64 } as const

export type PlaceName =
  | 'spring' | 'brook' | 'canyon' | 'cascades' | 'beaverPond' | 'footbridge' | 'gorge' | 'ravine' | 'floodplain' | 'pond' | 'outlet' | 'meadow' | 'mill' | 'boulders' | 'islands' | 'oldForest' | 'lake' | 'end'

interface Place extends Character {
  readonly name: PlaceName
  /** Where it begins, and over how many metres to both sides it blends into the one before. */
  readonly from: number
  readonly soft: number
}

/** From the source to the lake. The ravine and the floodplain follow the photos, the rest is invented. */
export const PLACES: readonly Place[] = [
  { name: 'spring', from: -Infinity, soft: 1, ...GORGE, slope: 0.045, wider: -0.3, banks: -0.45, trees: 0.8, fen: 0.7 },
  { name: 'brook', from: -438, soft: 9, ...FEN },
  // The same brook on the same ground: its walls stand on top of that, see canyon.ts.
  { name: 'canyon', from: -408, soft: 1, ...FEN },
  { name: 'cascades', from: -336, soft: 8, ...GORGE, slope: 0.035, wider: 0 },
  { name: 'beaverPond', from: -246, soft: 9, ...PLAIN, slope: 0.004, wider: 3.4, banks: 0.75, trees: 0.65, open: 0.35, fen: 0.6 },
  { name: 'footbridge', from: -160, soft: 5, ...RAVINE, slope: 0.012, wider: 0.3 },
  { name: 'gorge', from: -66, soft: 7, ...GORGE },
  { name: 'ravine', from: -8, soft: 8, ...RAVINE },
  { name: 'floodplain', from: 46, soft: 8, ...PLAIN },
  { name: 'pond', from: 115, soft: 7, ...PLAIN, wider: 3.7 },
  { name: 'outlet', from: 148, soft: 6, ...PLAIN },
  { name: 'meadow', from: 172, soft: 8, ...PLAIN, open: 1, trees: 0.06, wider: 0.1, meadow: 1 },
  { name: 'mill', from: 266, soft: 7, ...PLAIN, slope: 0.01, wider: 0.5, banks: 0.35, trees: 0.7 },
  { name: 'boulders', from: 348, soft: 8, ...RAVINE, slope: 0.028, wider: 0.45, trees: 0.8, fen: 0.3 },
  { name: 'islands', from: 436, soft: 9, ...PLAIN, slope: 0.009, wider: 2.3, open: 0.3 },
  { name: 'oldForest', from: 520, soft: 8, ...PLAIN, slope: 0.01, wider: 0.2, trees: 0.42, fen: 0.4 },
  { name: 'lake', from: 604, soft: 12, ...PLAIN, slope: 0.002, wider: 7, banks: 0.75, open: 0.7, trees: 0.8 },
  { name: 'end', from: 656, soft: 7, ...PLAIN },
]

/** A value of the character along the stream, with soft borders. */
export const characterAt = (key: keyof Character, x: number): number => PLACES.reduce((value, place, n) => {
  if (n === 0) return place[key]
  const change = place[key] - PLACES[n - 1]![key]
  return change === 0 ? value : value + change * smoothstep(place.from - place.soft, place.from + place.soft, x)
}, 0)

export const placeAt = (x: number): PlaceName => PLACES.findLast(({ from }) => x >= from)!.name

/** From here to there a place has its full character. */
export const extentOf = (name: PlaceName): readonly [from: number, to: number] => {
  const n = PLACES.findIndex((place) => place.name === name)
  const [place, next] = [PLACES[n]!, PLACES[n + 1]]
  return [place.from + place.soft, next ? next.from - next.soft : Infinity]
}
