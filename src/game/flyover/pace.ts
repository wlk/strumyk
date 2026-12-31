import { clamp } from '../../core/math'
import type { Sight } from '../../world/tour'
import { gliding } from './glide'
import { GRAIN } from './route'
import { metresBefore, turningOf, type Way } from './way'

/** Metres per second between two places. */
const CRUISE = 6.1
/**
 * No bend pushes the camera aside or up harder than `bend`, and at the ends of a way it sets out and comes to rest as hard as `end`,
 * m/s². `over`: faster and slower again within fewer metres than these is smoothed away.
 */
const GENTLE = { bend: 0.9, end: 0.4, over: 70 } as const
/** Between two places it is never slower than this, m/s, however many bends there are. */
const SLOWEST = 0.8
/** How much the way bends is measured over this many metres to both sides. */
const CHORD = 2
/** It passes a sight at the speed of that sight, from so many metres before it until it lies so many behind. What it looks at for long it passes as slowly all that time. */
const SLOW = { from: 14, to: -4 } as const
/** How softly one limit of the speed takes over from another: the higher, the harder. */
const CORNER = 4

/** The smaller of two speeds, without a corner where one takes over from the other. */
const softLeast = (a: number, b: number): number => (Math.min(a, b) <= 0 ? 0 : (a ** -CORNER + b ** -CORNER) ** (-1 / CORNER))

/** Metres per second at every place of a way: as fast as sights and bends allow, changing so slowly that nobody notices when, and at rest at both ends. */
const speedsOn = (way: Way, sights: readonly Sight[]): Float64Array => {
  const { x, y, z } = way
  const [count, chord] = [x.length, Math.round(CHORD / GRAIN)]
  /** How much a row of the way bends at a place, per metre. */
  const bend = (row: Float64Array, n: number): number => {
    const [before, after] = [row[Math.max(0, n - chord)]!, row[Math.min(count - 1, n + chord)]!]
    return Math.abs(before + after - 2 * row[n]!) / CHORD ** 2
  }
  const most = x.map((_, n) => clamp(Math.sqrt(GENTLE.bend / Math.max(1e-6, Math.hypot(bend(z, n), bend(y, n)))), SLOWEST, CRUISE))
  const wanted = most.map((allowed, n) => sights.reduce((slowest, { x: at, sight }) => {
    const before = metresBefore(way, x[n]!, at)
    const turning = turningOf(way, sight)
    const [from, to] = turning ? [turning.full, turning.gone] : [SLOW.from, SLOW.to]
    return before <= from && before >= to ? Math.min(slowest, sight.speed) : slowest
  }, allowed))
  return gliding(wanted, GENTLE.over / GRAIN, { low: most.map(() => SLOWEST), high: most })
    .map((speed, n) => softLeast(speed, Math.sqrt(2 * GENTLE.end * GRAIN * Math.min(n, count - 1 - n))))
}

/** When the camera is where, on a way from one end to the other. */
export interface Timetable {
  readonly seconds: number
  /** The place of the way, counted in its grains, so many seconds after the camera has left its first. */
  readonly placeAt: (seconds: number) => number
}

export const timetable = (way: Way, sights: readonly Sight[]): Timetable => {
  const { x, y, z } = way
  const [speed, reached] = [speedsOn(way, sights), new Float64Array(x.length)]
  const last = x.length - 1
  for (let n = 1; n <= last; n++) {
    const metres = Math.hypot(GRAIN, y[n]! - y[n - 1]!, z[n]! - z[n - 1]!)
    reached[n] = reached[n - 1]! + metres / ((speed[n]! + speed[n - 1]!) / 2)
  }
  /** The last place that the camera has reached by then. */
  const before = (seconds: number): number => {
    let [low, high] = [0, last - 1]
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (reached[middle]! <= seconds) low = middle
      else high = middle - 1
    }
    return low
  }
  return {
    seconds: reached[last]!,
    placeAt: (seconds) => {
      const n = before(seconds)
      const share = clamp((seconds - reached[n]!) / (reached[n + 1]! - reached[n]!), 0, 1)
      const [from, to] = [speed[n]!, speed[n + 1]!]
      // Evenly faster or slower from place to place: where the camera turns back, a steady speed between them would be a jolt.
      return n + (share * (2 * from + (to - from) * share)) / (from + to)
    },
  }
}
