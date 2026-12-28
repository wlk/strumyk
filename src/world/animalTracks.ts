import { smoothLine } from '../core/curve'
import { lerp } from '../core/math'
import { between, createRandom, type Random } from '../core/random'
import { mireAt, MIRES, spotIn, type Mire } from './mires'
import { placeIn, type Place, type Spot } from './site'
import { bedHeight } from './stream'
import { terrainHeight } from './terrain'
import { WALLOWS, type Wallow } from './wallow'

export type TrackKind = 'boar' | 'deer' | 'fox'

/**
 * How a grown animal walks. Metres: from one foot to the next one of the other side, how far the prints of both sides lie apart, and
 * how deep a foot goes into deep mud. `outward`: how far the toes point away from the way, radians. The hind feet of all three step
 * into the prints of the front feet, so four legs leave no more prints than two.
 */
interface Walk { readonly step: number; readonly apart: number; readonly depth: number; readonly outward: number }
export const WALKS: Readonly<Record<TrackKind, Walk>> = {
  boar: { step: 0.4, apart: 0.175, depth: 0.036, outward: 0.13 },
  deer: { step: 0.37, apart: 0.11, depth: 0.026, outward: 0.09 },
  // One foot before the other, as if it walked on a string.
  fox: { step: 0.34, apart: 0.03, depth: 0.018, outward: 0.02 },
}

export type Side = 'left' | 'right'
/** The middle of a print. Yaw 0 points toward -z, like the view of the player. */
export interface Print {
  readonly x: number
  readonly z: number
  readonly yaw: number
  readonly side: Side
  /** 1 for a grown animal. */
  readonly size: number
  /** Metres. */
  readonly depth: number
  /** 0 fresh, 1 so old that its edges have run and water has filled it. */
  readonly age: number
}
export interface Trail { readonly kind: TrackKind; readonly prints: readonly Print[] }

/** Tracks have random numbers of their own, so nothing else in the forest moves because of them. */
const SEED = 4177
/**
 * Who has been at each place of deep mud, in the order of `MIRES`. Chosen by hand, and few, because tracks should be a find: boars in
 * the fen and near their wallow, deer where they come through the meadow, foxes along shores.
 */
const VISITORS: readonly (readonly TrackKind[])[] = [
  ['boar', 'fox'], ['deer'], ['fox', 'deer'], ['deer', 'fox'], ['boar', 'deer'], ['boar', 'deer'], ['deer', 'deer'], ['fox'], ['boar', 'deer'], ['deer', 'fox'],
]

/** No two steps are alike: shares of a step, metres to the side, radians. */
const UNEVEN = { step: [0.92, 1.08], aside: 0.006, turned: 0.07 } as const
/** Mud that is less deep takes no clear print: the picture has none there. What lies lower than this above the usual water is flooded now and then, metres. */
const TAKES = { mud: 0.8, dry: 0.004 } as const
/** Fewer prints tell nothing. */
const LEAST = 3
/** Compared with a grown animal: old and young boars, and everybody else. */
const SIZES: Readonly<Record<'old' | 'young' | 'others', readonly [number, number]>> = { old: [0.96, 1.08], young: [0.58, 0.72], others: [0.92, 1.06] }
/** Mud runs together: the oldest prints have lost this share of their depth. */
const RUN = 0.45
/** Older prints than this are only dents, and nobody could tell whose they are. */
const OLDEST = 0.75
/** Points of a way for each of its corners. */
const FINE = 10

interface Walker { readonly kind: TrackKind; readonly size: number; readonly age: number }
/** Whether a print can be seen at a place. */
type Takes = (x: number, z: number) => boolean

/** Where the middle of an animal is, and where it is heading. */
interface Heading { readonly x: number; readonly z: number; readonly yaw: number }
const heading = ([ax, az]: Spot, [bx, bz]: Spot, share = 0): Heading => ({ x: lerp(ax, bx, share), z: lerp(az, bz, share), yaw: Math.atan2(ax - bx, az - bz) })

/** So many metres from the beginning of a line. Null beyond its end. */
const placeOn = (line: readonly Spot[], along: number): Heading | null => {
  let left = along
  for (let n = 0; n + 1 < line.length; n++) {
    const length = Math.hypot(line[n + 1]![0] - line[n]![0], line[n + 1]![1] - line[n]![1])
    if (left < length) return heading(line[n]!, line[n + 1]!, left / length)
    left -= length
  }
  return null
}

const otherThan = (side: Side): Side => (side === 'left' ? 'right' : 'left')

const printOf = ({ kind, size, age }: Walker, { x, z, yaw }: Heading, side: Side, random: Random): Print => {
  const { apart, depth, outward } = WALKS[kind]
  const out = side === 'right' ? 1 : -1
  const aside = out * apart * size / 2 + between(random, -UNEVEN.aside, UNEVEN.aside)
  return {
    x: x + Math.cos(yaw) * aside, z: z - Math.sin(yaw) * aside, yaw: yaw - out * outward + between(random, -UNEVEN.turned, UNEVEN.turned),
    side, size, depth: depth * size * (1 - RUN * age), age,
  }
}

/** What an animal leaves behind that goes through these corners. */
const walk = (walker: Walker, corners: readonly Spot[], takes: Takes, random: Random): Trail => {
  const line = smoothLine(corners, FINE)
  const step = WALKS[walker.kind].step * walker.size
  const prints: Print[] = []
  let side: Side = random() < 0.5 ? 'left' : 'right'
  let along = random() * step
  for (let place = placeOn(line, along); place; place = placeOn(line, along)) {
    const print = printOf(walker, place, side, random)
    if (takes(print.x, print.z)) prints.push(print)
    along += step * between(random, ...UNEVEN.step)
    side = otherThan(side)
  }
  return { kind: walker.kind, prints }
}

/** Both feet side by side, at the end of a trail. */
const stand = (walker: Walker, { kind, prints }: Trail, place: Heading, random: Random): Trail => {
  const side = otherThan(prints.at(-1)?.side ?? 'left')
  return { kind, prints: [...prints, ...[side, otherThan(side)].map((one) => printOf(walker, place, one, random))] }
}

/** How finely a place is searched for where its mud begins and ends. */
const SLICES = 40
/** A place in the mud: x, and from 0 beside the water to 1 where the mud gets too shallow for prints. Less is in the water, more among the leaves. */
type InMud = (x: number, share: number) => Spot

const inMud = (mire: Mire, takes: Takes): InMud => (x, share) => {
  const deep = Array.from({ length: SLICES + 1 }, (_, n) => (n / SLICES) * mire.reach).filter((beyond) => takes(...spotIn(mire, x, beyond)))
  return spotIn(mire, x, lerp(deep[0] ?? mire.reach * 0.4, deep.at(-1) ?? mire.reach * 0.6, share))
}

/** Comes along the bank, stands at the water and drinks, and goes on along the bank. */
const drink = (mire: Mire, walker: Walker, takes: Takes, random: Random): readonly Trail[] => {
  const at = inMud(mire, takes)
  const x = mire.x + between(random, -0.3, 0.3) * mire.half
  const from = random() < 0.5 ? 1 : -1
  const [comes, goes] = [x + from * between(random, 2, 2.7), x - from * between(random, 2, 2.7)]
  const comesBy = walk(walker, [at(comes, 1.1), at(lerp(comes, x, 0.5), 0.7), at(lerp(comes, x, 0.85), 0.5)], takes, random)
  return [
    stand(walker, comesBy, heading(at(x, 0.12), at(x, -0.5)), random),
    walk(walker, [at(lerp(x, goes, 0.12), 0.3), at(lerp(x, goes, 0.5), 0.6), at(goes, 1.1)], takes, random),
  ]
}

/** An old boar and a young one go through the mud and the water, side by side. */
const cross = (mire: Mire, { kind, age }: Walker, takes: Takes, random: Random): readonly Trail[] => {
  const at = inMud(mire, takes)
  const [x, slant] = [mire.x + between(random, -0.3, 0.3) * mire.half, between(random, 0.9, 1.6) * (random() < 0.5 ? 1 : -1)]
  const isComing = random() < 0.5
  return [SIZES.old, SIZES.young].map((sizes, n) => {
    const begins = x + n * between(random, 0.35, 0.6)
    const corners = [at(begins + slant, 1.1), at(begins + slant * between(random, 0.3, 0.6), 0.5), at(begins, -0.6)]
    return walk({ kind, size: between(random, ...sizes), age }, isComing ? corners.toReversed() : corners, takes, random)
  })
}

/** Along the shore, looking for what the water has left there. */
const follow = (mire: Mire, walker: Walker, takes: Takes, random: Random): readonly Trail[] => {
  const at = inMud(mire, takes)
  const [way, share] = [random() < 0.5 ? 1 : -1, between(random, 0.35, 0.6)]
  return [walk(walker, [-0.95, -0.45, 0, 0.45, 0.95].map((along) => at(mire.x + way * along * mire.half, share + between(random, -0.12, 0.12))), takes, random)]
}

const VISITS: Readonly<Record<TrackKind, typeof drink>> = { boar: cross, deer: drink, fox: follow }

const visit = (mire: Mire, kind: TrackKind, random: Random): readonly Trail[] => {
  const takes: Takes = (x, z) => mireAt(x, z) > TAKES.mud && terrainHeight(x, z) > bedHeight(x) + mire.level + TAKES.dry
  return VISITS[kind](mire, { kind, size: between(random, ...SIZES.others), age: random() * OLDEST }, takes, random)
}

/** Rounds of a wallow: how far out, as a share of its size, and how much of a whole round. */
const ROUNDS = [[0.86, 0.6], [0.94, 0.45]] as const
const CORNERS = 9

/** In and out on every way, and round the hollow. In its middle they roll, and no print is left. */
const wallowing = ({ frame, long, wide, ways }: Wallow, random: Random): readonly Trail[] => {
  const takes: Takes = (x, z) => mireAt(x, z) > TAKES.mud
  const go = (n: number, places: readonly Place[]): Trail =>
    walk({ kind: 'boar', size: between(random, ...(n % 2 === 0 ? SIZES.old : SIZES.young)), age: random() * OLDEST }, places.map((place) => placeIn(frame, ...place)), takes, random)
  return [
    ...ways.flatMap((way, n) => [go(n, way), go(n + 1, way.toReversed())]),
    ...ROUNDS.map(([share, part], n) => {
      const begins = random() * 2 * Math.PI
      return go(n, Array.from({ length: CORNERS }, (_, k): Place => {
        const angle = begins + (k / (CORNERS - 1)) * part * 2 * Math.PI
        return [Math.cos(angle) * long * share, Math.sin(angle) * wide * share]
      }))
    }),
  ]
}

export const createTracks = (): readonly Trail[] => [
  ...MIRES.flatMap((mire, n) => {
    const random = createRandom(SEED + n)
    return VISITORS[n]!.flatMap((kind) => visit(mire, kind, random))
  }),
  ...WALLOWS.flatMap((wallow, n) => wallowing(wallow, createRandom(SEED * 2 + n))),
].filter(({ prints }) => prints.length >= LEAST)

/** The tracks of the forest: the same on every load and for every player. */
export const TRACKS: readonly Trail[] = createTracks()
