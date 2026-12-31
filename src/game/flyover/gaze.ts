import { smoothstep, total, vec3, type Vec3 } from '../../core/math'
import { sightPlace, type Sight, type Turning } from '../../world/tour'
import { GRAIN } from './route'
import { along } from './rows'
import { metresBefore, turningOf, type Way } from './way'

/** Metres before a sight: there the camera begins to turn to it, and there it has. */
const NEAR = { begins: 46, has: 20 } as const
/**
 * The camera lets go of a sight this many metres before it flies past: nobody turns the head all the way round.
 * `aside`: for what lies beside the way, so many times its distance, which is an angle of about 45 degrees.
 */
const LET_GO = { least: 7, aside: 1, done: 0.3 } as const
/** Without a sight the camera looks along its way: at where it will be after so many metres, and so much lower, at the stream. */
const AHEAD = { metres: 20, lower: 1.9 } as const

export interface Look {
  readonly yaw: number
  readonly pitch: number
  /** How much of the look each sight has, from 0 to 1. */
  readonly shares: readonly number[]
}

/** Yaw and pitch from one place to another. */
const toward = (from: Vec3, to: Vec3): readonly [yaw: number, pitch: number] => {
  const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z]
  return [Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))]
}

/** A place of the way, counted in its grains. Beyond its ends the way goes straight on. */
export const placeOn = ({ heads, x, y, z }: Way, n: number): Vec3 => vec3(x[0]! + heads * n * GRAIN, along(y, n), along(z, n))

/** Where the camera looks from every place of a way: at the sights that it comes to, given in their order, and at its own way ahead between them. */
export const gazeOn = (way: Way, sights: readonly Sight[]): ((n: number) => Look) => {
  const places = sights.map(sightPlace)
  const turnings = sights.map(({ x, sight }, n): Turning => {
    const until = Math.max(LET_GO.least, LET_GO.aside * Math.abs(places[n]!.z - along(way.z, Math.abs(x - way.x[0]!) / GRAIN)))
    return turningOf(way, sight) ?? { from: NEAR.begins, full: NEAR.has, until, gone: until * LET_GO.done }
  })
  const isLarge = (n: number): boolean => sights[n]!.sight.turning !== undefined
  /** Whether one sight takes the look from another: a new one does from those before, and one that is looked at for long from all others. */
  const takes = (m: number, n: number): boolean => m !== n && (isLarge(m) === isLarge(n) ? m > n : isLarge(m))
  /** How much of the look each sight has. The camera turns to what comes, and all shares together are never more than the whole. */
  const looks = (x: number): readonly number[] => {
    const wanted = sights.map(({ x: at }, n) => {
      const [before, { from, full, until, gone }] = [metresBefore(way, x, at), turnings[n]!]
      return smoothstep(from, full, before) * smoothstep(gone, until, before)
    })
    return wanted.map((share, n) => wanted.reduce((left, other, m) => (takes(m, n) ? left * (1 - other) : left), share))
  }
  return (n) => {
    const eye = placeOn(way, n)
    const ahead = placeOn(way, n + AHEAD.metres / GRAIN)
    const [yaw, pitch] = toward(eye, vec3(ahead.x, ahead.y - AHEAD.lower, ahead.z))
    const shares = looks(eye.x)
    // Directions are mixed and not places: halfway between two places on both sides lies one that is close to the camera, and past that the look would fly round.
    const turned = (from: number, to: number, share: number): number => share * Math.atan2(Math.sin(to - from), Math.cos(to - from))
    const looked = places.map((place, m) => (shares[m] ? toward(eye, place) : null))
    return {
      yaw: yaw + total(looked.map((look, m) => (look ? turned(yaw, look[0], shares[m]!) : 0))),
      pitch: pitch + total(looked.map((look, m) => (look ? shares[m]! * (look[1] - pitch) : 0))),
      shares,
    }
  }
}
