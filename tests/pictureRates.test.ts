import { beforeAll, describe, expect, it } from 'vitest'
import { length, scale, sub, type Vec3 } from '../src/core/math'
import { loadRapier } from '../src/physics/physicsWorld'
import type { MoveIntent } from '../src/player/player'
import type { Bone } from '../src/player/skeleton'
import { walkScene, type Moment } from './walkScene'

beforeAll(loadRapier)

/** An old phone, most screens, and those of players. Between two steps of the simulation there can be four pictures, or none. */
const RATES = [30, 60, 144, 240] as const
/** Pace after pace, seconds each. */
const WALK: readonly (readonly [seconds: number, intent: Partial<MoveIntent>])[] = [
  [1.2, { forward: 1 }], [0.5, {}], [1, { forward: 1, slow: true }], [1.2, { forward: 1, run: true }], [0.6, {}], [1, { forward: -1 }], [0.8, { right: 1 }], [0.6, { forward: 1, right: -1 }], [0.5, {}],
  [0.3, { forward: 1, run: true, jump: true }], [0.9, { forward: 1, run: true }], [0.6, { forward: 1, crouch: true }], [0.5, {}],
]
/** Somebody who runs downhill is the fastest: m/s. */
const MOST: readonly (readonly [bone: Bone, speed: number])[] = [['left:foot', 15.5], ['right:foot', 15.5], ['left:shin', 17], ['right:shin', 17], ['pelvis', 7]]
const SLOPES = [['level ground', 0], ['a way uphill', 0.27], ['a way downhill', -0.27]] as const

/** How fast a bone moves from one picture to the next, m/s, and when that is. */
const fastest = (moments: readonly Moment[], bone: Bone, rate: number): { readonly speed: number; readonly time: number } => {
  const places = moments.map(({ pose }): Vec3 => pose.get(bone)!.position)
  const speeds = places.slice(1).map((place, n) => length(scale(sub(place, places[n]!), rate)))
  const speed = Math.max(...speeds)
  return { speed, time: speeds.indexOf(speed) / rate }
}

describe('however many pictures there are in a second', () => {
  describe.each(SLOPES)('on %s', (_, slope) => {
    it.each(RATES)('no boot, knee or hip jumps at %i', (rate) => {
      const scene = walkScene({ rate, groundAt: (ahead) => ahead * slope })
      const moments: Moment[] = []
      for (const [seconds, intent] of WALK) scene.go(seconds, intent, (moment) => moments.push(moment))
      for (const [bone, most] of MOST) {
        const { speed, time } = fastest(moments, bone, rate)
        expect(speed, `${bone} after ${time.toFixed(2)} s`).toBeLessThan(most)
      }
    })
  })
})
