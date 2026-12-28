import { clamp, smoothstep, vec3, type Vec3 } from '../../core/math'
import type { Layout } from '../../world/layout'
import { sightPlace, TOUR, type TourSight, type TourStop } from '../../world/tour'
import { gliding } from './glide'
import { GRAIN, planRoute, type Route } from './route'
import { along, bent } from './rows'

/** Where the camera is, and where it looks: yaw 0 toward -z, as the eyes of a walker. */
export interface FlightPose { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly pitch: number }

/** A flight along the stream, worked out before it begins. */
export interface Flight {
  /** How long it takes. */
  readonly seconds: number
  /** The camera so many seconds after the beginning. Before and after the flight it rests at its ends. */
  readonly poseAt: (seconds: number) => FlightPose
  /** The place that the camera has turned to then, or null on the way between two. */
  readonly sightAt: (seconds: number) => string | null
}

/** Metres per second between two places. */
const CRUISE = 6.8
/** The flight sets out and comes to rest at these speeds, m/s. */
const ENDS = { out: 1.6, rest: 0.8 } as const
/**
 * No bend pushes the camera aside or up harder than `bend`, and it sets out and comes to rest no harder than `change`, m/s².
 * `over`: faster and slower again within fewer metres than these is smoothed away.
 */
const GENTLE = { bend: 0.9, change: 0.6, over: 70 } as const
/** How much the way bends is measured over this many metres to both sides. */
const CHORD = 2
/** Metres before a sight: there the camera begins to turn to it, and there it has. */
const NEAR = { begins: 46, has: 20 } as const
/** It passes a sight at the speed of that sight, from so many metres before it until it lies so many behind. */
const SLOW = { from: 14, to: -4 } as const
/**
 * The camera lets go of a sight this many metres before it flies past: nobody turns the head all the way round.
 * `aside`: for what lies beside the way, so many times its distance, which is an angle of about 45 degrees.
 */
const LET_GO = { least: 7, aside: 1, done: 0.3 } as const
/** From this share of the look on, a sight is named. Its name stays until the next one, or until the sight lies behind. */
const NAMED = 0.4
/** Without a sight the camera looks along its way: at where it will be after so many metres, and so much lower, at the stream. */
const AHEAD = { metres: 20, lower: 1.9 } as const
/** The camera is worked out for moments this far apart, seconds, and bent smoothly between them. */
const TICK = 0.1
/** Turns to one side and back again within fewer seconds than these are smoothed away: the head of a calm person, not of a bird. */
const STEADY = { yaw: 9, pitch: 10 } as const
/** Nobody looks straight down or up, radians. */
const PITCH = { down: -0.95, up: 0.35 } as const

type Sight = TourStop & { readonly sight: TourSight }

/** Metres per second at every place of the way: as fast as sights and bends allow, and changing so slowly that nobody notices when. */
const speeds = ({ from, count, y, z }: Route, sights: readonly Sight[]): Float64Array => {
  const chord = Math.round(CHORD / GRAIN)
  /** How much a row of the way bends at a place, per metre. */
  const bend = (row: Float64Array, n: number): number => {
    const [before, after] = [row[Math.max(0, n - chord)]!, row[Math.min(count - 1, n + chord)]!]
    return Math.abs(before + after - 2 * row[n]!) / CHORD ** 2
  }
  /** As fast as it may be so many places after an end of the way. */
  const near = (end: number, places: number): number => Math.sqrt(end ** 2 + 2 * GENTLE.change * places * GRAIN)
  const most = Float64Array.from({ length: count }, (_, n) =>
    Math.min(CRUISE, near(ENDS.out, n), near(ENDS.rest, count - 1 - n), Math.sqrt(GENTLE.bend / Math.max(1e-6, Math.hypot(bend(z, n), bend(y, n))))))
  const wanted = most.map((allowed, n) => {
    const x = from - n * GRAIN
    return sights.reduce((slowest, { x: at, sight }) => (x - at <= SLOW.from && x - at >= SLOW.to ? Math.min(slowest, sight.speed) : slowest), allowed)
  })
  return gliding(wanted, GENTLE.over / GRAIN, { low: most.map(() => ENDS.rest), high: most })
}

/** The place on the way, counted in its grains, for every moment of the flight. */
const timetable = ({ count, y, z }: Route, speed: Float64Array): Float64Array => {
  const reached = new Float64Array(count)
  for (let n = 1; n < count; n++) {
    const metres = Math.hypot(GRAIN, y[n]! - y[n - 1]!, z[n]! - z[n - 1]!)
    reached[n] = reached[n - 1]! + metres / ((speed[n]! + speed[n - 1]!) / 2)
  }
  const moments = Math.ceil(reached[count - 1]! / TICK) + 1
  let n = 0
  return Float64Array.from({ length: moments }, (_, tick) => {
    const now = Math.min(tick * TICK, reached[count - 1]!)
    while (n < count - 2 && reached[n + 1]! < now) n++
    return n + clamp((now - reached[n]!) / Math.max(1e-9, reached[n + 1]! - reached[n]!), 0, 1)
  })
}

/** What the camera looks at while nothing is to be seen: its own way ahead, and the stream below it. */
const wayAhead = (route: Route, at: number): Vec3 => {
  const there = at + AHEAD.metres / GRAIN
  return vec3(route.from - there * GRAIN, along(route.y, there) - AHEAD.lower, along(route.z, there))
}

/**
 * How much of the look each sight has. A new one takes it from those before: the camera turns to what comes, and
 * all shares together are never more than the whole.
 */
const looks = (sights: readonly Sight[], letGo: readonly number[], x: number): readonly number[] => {
  const wanted = sights.map(({ x: at }, n) => {
    const before = x - at
    return smoothstep(NEAR.begins, NEAR.has, before) * smoothstep(letGo[n]! * LET_GO.done, letGo[n]!, before)
  })
  return wanted.map((share, n) => wanted.slice(n + 1).reduce((left, later) => left * (1 - later), share))
}

/** Yaw and pitch from one place to another. */
const toward = (from: Vec3, to: Vec3): readonly [yaw: number, pitch: number] => {
  const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z]
  return [Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))]
}

/** Angles that go on from one to the next without the jump from one end of the circle to the other. */
const unwound = (angles: Float64Array): Float64Array => {
  let turns = 0
  return angles.map((angle, n) => {
    if (n > 0) turns += Math.round((angles[n - 1]! - angle) / (2 * Math.PI))
    return angle + turns * 2 * Math.PI
  })
}

const isSight = (stop: TourStop): stop is Sight => stop.sight !== null

/** The flight from the lake up to the spring. The forest is the same on every load, and so is this. */
export const planFlight = (layout: Layout, stops: readonly TourStop[] = TOUR): Flight => {
  const route = planRoute(layout, stops)
  const sights = stops.filter(isSight)
  const places = sights.map(sightPlace)
  const letGo = sights.map(({ x }, n) => Math.max(LET_GO.least, LET_GO.aside * Math.abs(places[n]!.z - along(route.z, (route.from - x) / GRAIN))))
  const at = timetable(route, speeds(route, sights))
  const seconds = (at.length - 1) * TICK
  const [px, py, pz] = [at.map((n) => route.from - n * GRAIN), at.map((n) => along(route.y, n)), at.map((n) => along(route.z, n))]
  const named = new Int16Array(at.length)
  const [yaws, pitches] = [new Float64Array(at.length), new Float64Array(at.length)]
  at.forEach((n, tick) => {
    const eye = vec3(px[tick]!, py[tick]!, pz[tick]!)
    const shares = looks(sights, letGo, eye.x)
    const free = 1 - shares.reduce((sum, share) => sum + share, 0)
    const ahead = wayAhead(route, n)
    const goal = places.reduce((sum, place, m) => vec3(sum.x + place.x * shares[m]!, sum.y + place.y * shares[m]!, sum.z + place.z * shares[m]!),
      vec3(ahead.x * free, ahead.y * free, ahead.z * free))
    const most = shares.reduce((best, share, m) => (share > shares[best]! ? m : best), 0)
    const before = tick > 0 ? named[tick - 1]! : -1
    named[tick] = shares.length > 0 && shares[most]! >= NAMED ? most : before >= 0 && eye.x > sights[before]!.x ? before : -1
    ;[yaws[tick], pitches[tick]] = toward(eye, goal)
  })
  const yaw = gliding(unwound(yaws), STEADY.yaw / TICK)
  const pitch = gliding(pitches, STEADY.pitch / TICK).map((angle) => clamp(angle, PITCH.down, PITCH.up))
  const tickOf = (time: number): number => clamp(time, 0, seconds) / TICK
  return {
    seconds,
    poseAt: (time) => {
      const tick = tickOf(time)
      return { x: bent(px, tick), y: bent(py, tick), z: bent(pz, tick), yaw: bent(yaw, tick), pitch: bent(pitch, tick) }
    },
    sightAt: (time) => sights[named[Math.round(tickOf(time))]!]?.sight.name ?? null,
  }
}
