import { clamp01, smoothstep, softMin } from '../core/math'
import { fbm2, noise2 } from '../core/noise'
import { between, createRandom } from '../core/random'
import { nearestIn } from '../core/tables'

/**
 * Sandstone lies in beds, one on top of the other. Some of the joints between them weather to deep grooves, others hardly show, and none
 * is the same all along the wall: beds of one height, each with its groove, looked like masonry. Metres everywhere.
 */
interface Bed {
  readonly from: number
  readonly to: number
  /** How far it stands out, and how pale it is, 0..1. */
  readonly out: number
  readonly tone: number
  /** How deep the groove below it is, 0..1. */
  readonly groove: number
}
const BEDS = { seed: 4207, from: -4, to: 18, thin: [0.16, 0.4], thick: [0.7, 1.9], thinOnes: 0.45, out: 0.09, deepOnes: 0.36 } as const
const beds: readonly Bed[] = (() => {
  const random = createRandom(BEDS.seed)
  const all: Bed[] = []
  for (let low: number = BEDS.from; low < BEDS.to;) {
    const thick = between(random, ...(random() < BEDS.thinOnes ? BEDS.thin : BEDS.thick) as readonly [number, number])
    all.push({ from: low, to: low + thick, out: between(random, -BEDS.out, BEDS.out), tone: random(), groove: random() < BEDS.deepOnes ? between(random, 0.7, 1) : between(random, 0.05, 0.35) })
    low += thick
  }
  return all
})()
/** Which bed there is at a height: they are asked for with every point. */
const FINE = 0.02
const numbers = Uint8Array.from({ length: Math.ceil((BEDS.to - BEDS.from) / FINE) }, (_, n) => beds.findIndex(({ to }) => to > BEDS.from + (n + 0.5) * FINE))
const numberAt = (layer: number): number => nearestIn(numbers, Math.floor((layer - BEDS.from) / FINE))
/** The bed at a height, and the height of its middle. */
export const bedAt = (layer: number): Bed => beds[numberAt(layer)]!

/** The beds lie at a slant along the stream, metres for every metre, and are bent: by how much, and over which distances along the wall and up. */
const SLANT = { per: 0.03, bent: 0.55, long: 13, pinched: 0.3, short: 5, tall: 3.5 } as const
/** How much higher the layer that lies at a place was when the sand came down. */
export const slantAt = (x: number, above: number, side: number): number =>
  x * SLANT.per + SLANT.bent * noise2(x / SLANT.long, side) + SLANT.pinched * noise2(x / SLANT.short, above / SLANT.tall + side * 9)

/** Upright joints cut through a few metres of rock: how far apart they are, how much astray as a share of that, over which height, how many of them opened, how deep and wide. */
const JOINTS = { apart: 3.7, astray: 0.42, tall: 2.6, opened: 0.42, deep: 0.2, wide: 0.06, slanted: 0.12 } as const
/** The groove between two beds, and how the edges beside it are worn. */
const GROOVE = { deep: 0.15, wide: 0.07, worn: 0.08, soft: 0.28 } as const
/** Bumps: how high, and how long and tall. */
const BUMPS = { large: 0.26, long: 3.4, tall: 2.6, middle: 0.12, lump: 1.1, flat: 0.62, small: 0.045, rough: 0.34, thin: 0.2 } as const
/** Floods and frost have eaten into the foot, up to this height. */
const HOLLOWED = { deep: 0.28, high: 1.3 } as const
/** The rock stands out no further than this: whoever leans against the wall must not look into it. */
const MOST = { out: 0.12, soft: 0.14 } as const

export interface Relief {
  /** How far the rock stands out of an even wall, below zero how far back it lies. */
  readonly out: number
  /** 0 on the open face, 1 deep in a crack. */
  readonly deep: number
  readonly tone: number
}

const jointAt = (cell: number, storey: number): number => cell + 0.5 + JOINTS.astray * noise2(cell, storey * 5 + 3)
/** How deep a joint is where one runs, 0..1. */
const crackAt = (along: number, above: number, side: number): number => {
  const storey = Math.floor(above / JOINTS.tall + side * 7 + 0.4 * noise2(along / 6, side * 3))
  const at = (along + above * JOINTS.slanted * noise2(storey, side * 3 + 1)) / JOINTS.apart + storey * 0.37
  const cell = Math.floor(at)
  return [cell - 1, cell, cell + 1].reduce((most, n) => {
    if (0.5 + 0.5 * noise2(n, storey * 11 + 40) > JOINTS.opened) return most
    const away = (at - jointAt(n, storey)) * JOINTS.apart
    return Math.max(most, Math.exp(-((away / JOINTS.wide) ** 2)))
  }, 0)
}

/** The face of the rock: `along` the wall, `above` its foot, on one `side` of the canyon. `layer`: the height with the slant of the beds. */
export const reliefAt = (along: number, layer: number, above: number, side: number): Relief => {
  const n = numberAt(layer)
  const { from, to, out: stands, tone, groove: below } = beds[n]!
  const overhead = beds[n + 1]?.groove ?? 0
  const [up, down] = [to - layer, layer - from]
  const isBelow = down < up
  const [nearest, depth, edge] = isBelow ? [down, below, from] : [up, overhead, to]
  const shows = depth * clamp01(0.55 + 0.9 * noise2(along / 2.4 + side * 17, edge * 7))
  const groove = Math.exp(-((nearest / GROOVE.wide) ** 2)) * shows
  const worn = GROOVE.worn * shows * (1 - smoothstep(0, GROOVE.soft, nearest))
  const crack = crackAt(along, above, side)
  const large = BUMPS.large * fbm2(along / BUMPS.long + side * 9, layer / BUMPS.tall, 2) * 1.3
  const middle = BUMPS.middle * fbm2(along / BUMPS.lump + side * 5, layer / BUMPS.flat, 2) * 1.3
  const small = BUMPS.small * fbm2(along / BUMPS.rough, layer / BUMPS.thin + side * 31, 2) * 1.3
  const eaten = HOLLOWED.deep * (1 - smoothstep(0, HOLLOWED.high, above)) * (0.5 + 0.5 * noise2(along / 2.6, side * 5))
  // A bed stands out here and lies back there.
  const stood = stands * (0.4 + noise2(along / 4.6 + side * 3, n * 3))
  const out = stood + large + middle + small - worn - groove * GROOVE.deep - crack * JOINTS.deep - eaten
  return { out: softMin(out, MOST.out, MOST.soft), deep: clamp01(Math.max(groove * 0.9, crack) + eaten * 1.2 + (worn - small - middle * 0.5) * 2.4), tone }
}
