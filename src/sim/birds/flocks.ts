import type { Formation, Habits } from '../../config/skyBirds'
import { between, type Random } from '../../core/random'

/** Where one bird keeps among the others, metres from the way that they follow together. */
export interface Member {
  readonly behind: number
  /** To the right. */
  readonly aside: number
  readonly above: number
  /** It never keeps its place exactly, but gets so far to both sides of it, metres. */
  readonly drifts: number
  /** Around 1. */
  readonly size: number
  /** 0..1: makes it a little different from the others. */
  readonly seed: number
}

type Place = Pick<Member, 'behind' | 'aside' | 'above'>

/** How far the arms of a wedge open to both sides, radians. One of them is mostly longer. */
const WEDGE = { opens: 0.62, longer: [0.35, 0.65] } as const
/** How long, wide and high a flock is, in parts of the room that one bird needs. */
const LOOSE = { long: 0.9, wide: 0.75, high: 0.3, closest: 0.55 } as const
const CLOUD = { long: 0.95, wide: 0.75, high: 0.42 } as const
const TRIES = 12
/** No more than so many go one behind the other. */
const NARROW = 7
/** Nobody flies further below the way of the others than this, metres: it is planned to be clear of ground and crowns by little more. */
const LOWEST = 1.5
/** How far a bird drifts from its place, in parts of the room that it needs, but no further than this share of what there is beside its way. */
const DRIFTS: Readonly<Record<Formation, number>> = { loose: 0.14, cloud: 0.7, wedge: 0.04 }
const SHARE = 0.4

const wedge = (random: Random, count: number, room: number): readonly Place[] => {
  const right = Math.round((count - 1) * between(random, ...WEDGE.longer))
  const placeOf = (rank: number, side: 1 | -1): Place => ({
    behind: rank * room * Math.cos(WEDGE.opens) * between(random, 0.96, 1.04), aside: side * rank * room * Math.sin(WEDGE.opens) * between(random, 0.96, 1.04), above: between(random, -0.1, 0.1) * room,
  })
  return Array.from({ length: count }, (_, n) => (n <= right ? placeOf(n, 1) : placeOf(n - right, -1)))
}

const apart = (a: Place, b: Place): number => Math.hypot(a.behind - b.behind, a.aside - b.aside, a.above - b.above)

/** Everybody somewhere, but nobody in the way of another one. */
const loose = (random: Random, count: number, room: number): readonly Place[] => {
  const reach = room * Math.cbrt(count) * 1.6
  const somewhere = (): Place => ({ behind: between(random, 0, 1) * reach * LOOSE.long, aside: between(random, -0.5, 0.5) * reach * LOOSE.wide * 1.6, above: between(random, -0.5, 0.5) * reach * LOOSE.high * 2 })
  return Array.from({ length: count }).reduce<readonly Place[]>((places) => {
    const tries = Array.from({ length: TRIES }, somewhere)
    const nearest = (place: Place): number => Math.min(...places.map((other) => apart(place, other)))
    return [...places, tries.find((place) => nearest(place) > room * LOOSE.closest) ?? tries.toSorted((a, b) => nearest(b) - nearest(a))[0]!]
  }, [])
}

/** A cloud is densest in its middle. */
const cloud = (random: Random, count: number, room: number): readonly Place[] => {
  const reach = room * Math.cbrt(count)
  return Array.from({ length: count }, () => {
    const [far, turn, up] = [Math.cbrt(random()) * reach, random() * 2 * Math.PI, between(random, -1, 1)]
    const level = Math.sqrt(1 - up * up)
    return { behind: (1 + Math.cos(turn) * level * (far / reach)) * reach * CLOUD.long, aside: Math.sin(turn) * level * far * CLOUD.wide, above: up * far * CLOUD.high }
  })
}

const FORMATIONS: Readonly<Record<Formation, (random: Random, count: number, room: number) => readonly Place[]>> = { loose, cloud, wedge }

/**
 * Birds that fly together, the first one at the head. `width`: how much of their usual width there is room for. `beside`: how far they
 * get from their way without touching anything, metres.
 */
export const flockOf = (random: Random, { flock: [least, most], room, formation }: Pick<Habits, 'flock' | 'room' | 'formation'>, width = 1, beside = Infinity): readonly Member[] => {
  const count = Math.round(between(random, least, width < 1 ? Math.min(most, NARROW) : most))
  const places = FORMATIONS[formation](random, count, room)
  const first = Math.min(...places.map(({ behind }) => behind))
  const drifts = Math.min(room * DRIFTS[formation], beside * SHARE)
  const widest = Math.max(1e-6, ...places.map(({ aside }) => Math.abs(aside)))
  const narrow = Math.min(width, (beside - drifts) / widest)
  const high = Math.sqrt(width)
  const lift = Math.max(0, -LOWEST - Math.min(...places.map(({ above }) => above)) * high)
  return places.map(({ behind, aside, above }) => ({
    behind: (behind - first) / high, aside: aside * narrow, above: above * high + lift, drifts, size: between(random, 0.94, 1.06), seed: random(),
  }))
}
