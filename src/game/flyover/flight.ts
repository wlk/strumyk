import { clamp, lerp, smoothstep, vec3, type Vec3 } from '../../core/math'
import type { Passing } from '../../sim/fauna/watcher'
import type { Layout } from '../../world/layout'
import { isSight, TOUR, type Heading, type Sight, type TourStop } from '../../world/tour'
import { gazeOn, placeOn, type Look } from './gaze'
import { gliding } from './glide'
import { timetable, type Timetable } from './pace'
import { GRAIN, planRoute } from './route'
import { bent } from './rows'
import { backAlong, metresBefore, upstream, type Way } from './way'

/** Where the camera is, and where it looks: yaw 0 toward -z, as the eyes of a walker. */
export interface FlightPose { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly pitch: number }

/** A flight up the stream and down again, over and over, worked out before it begins. */
export interface Flight {
  /** How long one round takes: both ways, and the turns at their ends. The next one begins without a break. */
  readonly seconds: number
  /** The camera so many seconds after the beginning, in whatever round that is. */
  readonly poseAt: (seconds: number) => FlightPose
  /** Where it is and looks when it passes a place of the stream. */
  readonly passes: Passing
  /** The place that the camera has turned to then, or null on the way between two. */
  readonly sightAt: (seconds: number) => string | null
  /** How much of a year has passed then, from 0 to 1. Each way takes a year, so before and after a turn it is the same season. */
  readonly yearAt: (seconds: number) => number
}

/** The camera is worked out for moments about this far apart, seconds, and bent smoothly between them. */
const TICK = 0.1
/** Turns to one side and back again within fewer seconds than these are smoothed away: the head of a calm person, not of a bird. */
const STEADY = { yaw: 9, pitch: 10 } as const
/** What comes before and after a round counts for how it begins and ends, seconds. */
const AROUND = 40
/** Nobody looks straight down or up, radians. */
const PITCH = { down: -0.95, up: 0.35 } as const
/** From this share of the look on, a sight is named. Its name stays until the next one, or until the sight lies behind. */
const NAMED = 0.4
/**
 * Where a way ends the camera hovers and turns round, from and to so many seconds after it stands still. At the spring it turns
 * late, because it comes to look at it. Over the lake it turns early, and sees the jetty before it is there.
 */
const TURNS = { spring: { from: -3.5, to: 8 }, lake: { from: -7, to: 4.5 } } as const
/** The flight is first seen when the camera has turned round over the lake, so many seconds after it stood still. */
const BEGINS = TURNS.lake.to
/**
 * The yaw of a look up the stream and down. It turns through all that lies between the two: both times over the right bank, so that
 * it never winds up. There the sun is behind the camera, and the lake is open.
 */
const YAW = { up: Math.PI / 2, down: (3 * Math.PI) / 2 } as const

/** What is left of a value after as many wholes as fit into it, also for one below zero. */
const within = (value: number, whole: number): number => ((value % whole) + whole) % whole
/** The same angle, written as the one nearest to another. */
const nearTo = (middle: number, angle: number): number => middle + Math.atan2(Math.sin(angle - middle), Math.cos(angle - middle))

/** One way of the flight from end to end, with its sights in their order. */
interface Leg extends Timetable { readonly way: Way; readonly sights: readonly Sight[]; readonly lookFrom: (n: number) => Look }
const legOf = (way: Way, sights: readonly Sight[]): Leg => ({ ...timetable(way, sights), way, sights, lookFrom: gazeOn(way, sights) })

/** The camera at one moment, before its look is steadied. */
interface Moment { readonly eye: Vec3; readonly yaw: number; readonly pitch: number; readonly leg: Leg; readonly shares: readonly number[] }

/** Both ways as one round, by the seconds since the camera stood still over the lake. */
const roundOf = (up: Leg, down: Leg): { readonly seconds: number; readonly at: (now: number) => Moment } => {
  const seconds = up.seconds + down.seconds
  const last = up.way.x.length - 1
  /** How far it has turned to look down the stream: 0 on the way up, 1 on the way down. */
  const turned = (now: number): number => {
    const isNearSpring = now > up.seconds / 2 && now < up.seconds + down.seconds / 2
    if (isNearSpring) return smoothstep(TURNS.spring.from, TURNS.spring.to, now - up.seconds)
    return 1 - smoothstep(TURNS.lake.from, TURNS.lake.to, now < up.seconds ? now : now - seconds)
  }
  return {
    seconds,
    at: (now) => {
      const leg = now < up.seconds ? up : down
      const n = leg === up ? up.placeAt(now) : last - down.placeAt(now - up.seconds)
      const [round, own] = [turned(now), leg.lookFrom(leg === up ? n : last - n)]
      // The other look only counts while it turns.
      const [ahead, back] = [leg === up || round === 1 ? own : up.lookFrom(n), leg === down || round === 0 ? own : down.lookFrom(last - n)]
      return {
        leg, shares: own.shares, eye: placeOn(up.way, n), pitch: lerp(ahead.pitch, back.pitch, round),
        yaw: lerp(nearTo(YAW.up, ahead.yaw), nearTo(YAW.down, back.yaw), round),
      }
    },
  }
}

/** The name of the place in view at each of these moments, or null between two. */
const namesOf = (moments: readonly Moment[]): readonly (string | null)[] => {
  let [leg, named]: [Leg | null, number] = [null, -1]
  return moments.map(({ eye, leg: now, shares }) => {
    const { way, sights } = now
    const most = shares.reduce((best, share, n) => (share > shares[best]! ? n : best), 0)
    // The last name of a way stays until the camera turns back: it is still there.
    const stays = now === leg && named >= 0 && (named === sights.length - 1 || metresBefore(way, eye.x, sights[named]!.x) > 0)
    named = shares.length > 0 && shares[most]! >= NAMED ? most : stays ? named : -1
    leg = now
    return sights[named]?.sight.name ?? null
  })
}

/** The flight from the lake up to the spring and back. The forest is the same on every load, and so is this. */
export const planFlight = (layout: Layout, stops: readonly TourStop[] = TOUR): Flight => {
  const upward = upstream(planRoute(layout, stops))
  const sightsOn = (way: Heading): readonly Sight[] => stops.filter(isSight).filter(({ sight: { only } }) => only === undefined || only === way)
  const [up, down] = [legOf(upward, sightsOn('up')), legOf(backAlong(upward), sightsOn('down').toReversed())]
  const [round, last] = [roundOf(up, down), upward.x.length - 1]
  const { seconds } = round
  const count = Math.round(seconds / TICK)
  const [tick, margin] = [seconds / count, Math.ceil(AROUND / TICK)]
  const clock = (time: number): number => within(time + BEGINS, seconds)
  const moments = Array.from({ length: count + 2 * margin }, (_, n) => round.at(clock((n - margin) * tick)))
  const rowOf = (valueOf: (moment: Moment) => number): Float64Array => Float64Array.from(moments, valueOf)
  const [x, y, z] = [rowOf(({ eye }) => eye.x), rowOf(({ eye }) => eye.y), rowOf(({ eye }) => eye.z)]
  const yaw = gliding(rowOf((moment) => moment.yaw), STEADY.yaw / TICK)
  const pitch = gliding(rowOf((moment) => moment.pitch), STEADY.pitch / TICK).map((angle) => clamp(angle, PITCH.down, PITCH.up))
  const names = namesOf(moments)
  const placeIn = (time: number): number => margin + within(time, seconds) / tick
  return {
    seconds,
    poseAt: (time) => {
      const at = placeIn(time)
      const eye = vec3(bent(x, at), bent(y, at), bent(z, at))
      return { ...eye, yaw: bent(yaw, at), pitch: bent(pitch, at) }
    },
    passes: (at, heads) => {
      const n = clamp((upward.x[0]! - at) / GRAIN, 0, last)
      return { ...placeOn(upward, n), yaw: heads === -1 ? up.lookFrom(n).yaw : down.lookFrom(last - n).yaw }
    },
    sightAt: (time) => names[Math.floor(placeIn(time))] ?? null,
    yearAt: (time) => {
      const now = clock(time)
      return now < up.seconds ? now / up.seconds : (now - up.seconds) / (seconds - up.seconds)
    },
  }
}
