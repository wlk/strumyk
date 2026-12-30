import { smoothstep, vec3, type Vec3 } from '../../core/math'
import { sightPlace, type Sight } from '../../world/tour'
import { GRAIN } from './route'
import { along } from './rows'
import { metresBefore, type Way } from './way'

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
  const letGo = sights.map(({ x }, n) => Math.max(LET_GO.least, LET_GO.aside * Math.abs(places[n]!.z - along(way.z, Math.abs(x - way.x[0]!) / GRAIN))))
  /**
   * How much of the look each sight has. A new one takes it from those before: the camera turns to what comes, and all shares
   * together are never more than the whole.
   */
  const looks = (x: number): readonly number[] => {
    const wanted = sights.map(({ x: at }, n) => {
      const before = metresBefore(way, x, at)
      return smoothstep(NEAR.begins, NEAR.has, before) * smoothstep(letGo[n]! * LET_GO.done, letGo[n]!, before)
    })
    return wanted.map((share, n) => wanted.slice(n + 1).reduce((left, later) => left * (1 - later), share))
  }
  return (n) => {
    const [eye, there] = [placeOn(way, n), placeOn(way, n + AHEAD.metres / GRAIN)]
    const shares = looks(eye.x)
    const free = 1 - shares.reduce((sum, share) => sum + share, 0)
    const goal = places.reduce((sum, place, m) => vec3(sum.x + place.x * shares[m]!, sum.y + place.y * shares[m]!, sum.z + place.z * shares[m]!),
      vec3(there.x * free, (there.y - AHEAD.lower) * free, there.z * free))
    const [yaw, pitch] = toward(eye, goal)
    return { yaw, pitch, shares }
  }
}
