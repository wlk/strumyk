import type { SkyBird } from '../../config/skyBirds'
import { vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import { MOUNTAIN } from '../../world/land/mountain'
import { zAt } from '../../world/stream'
import { aside, toward, type Place } from '../fauna/walking'
import type { Airspace } from './airspace'
import { Track } from './track'

/** Radius of the circles and their height above the crowns, metres, how many there are, and corners of one of them. */
const CIRCLES = { radius: [17, 27], above: [9, 20], turns: [2.2, 3.4], corners: 10, drift: 9, climbs: [0.15, 0.4] } as const
/** Corners of the straight ways to them and away from them, metres from the last circle. */
const STRAIGHT = [22, 48, 78, 110, 144] as const
/** So many directions are tried to come from. */
const TRIES = 8
/** Circling is worth it when somebody is within so many metres. */
const NEAR = 85
const TURN = 2 * Math.PI

/** Places with an open sky above them: the lake, the meadow, the canyon, the top of the mountain and the pond. */
const OPEN: readonly (Place & { readonly birds: readonly SkyBird[] })[] = [
  { x: 630, z: zAt(630, 0), birds: ['eagle', 'raven', 'stork'] }, { x: 212, z: zAt(212, 6), birds: ['stork', 'raven', 'eagle'] },
  { x: -374, z: zAt(-374, 0), birds: ['raven'] }, { x: MOUNTAIN.x, z: MOUNTAIN.z, birds: ['raven', 'eagle'] }, { x: 131, z: zAt(131, 0), birds: ['stork'] },
]

const apart = (a: Place, b: Place): number => Math.hypot(a.x - b.x, a.z - b.z)

/** From far away, some turns over an open place that is near, and off again. */
export const circle = (air: Airspace, random: Random, watcher: Place, bird: SkyBird): Track | null => {
  const [place] = OPEN.filter((open) => open.birds.includes(bird) && apart(open, watcher) < NEAR).toSorted((a, b) => apart(a, watcher) - apart(b, watcher))
  if (!place) return null
  const [radius, turns, side] = [between(random, ...CIRCLES.radius), between(random, ...CIRCLES.turns), random() < 0.5 ? 1 : -1]
  const corners = Math.round(turns * CIRCLES.corners)
  const [drift, drifts] = [random() * TURN, between(random, 0, CIRCLES.drift)]
  const ringFrom = (from: number): readonly Place[] => Array.from({ length: corners + 1 }, (_, n) =>
    aside(aside(place, drift, drifts * (n / corners - 0.5)), from + side * (n / CIRCLES.corners) * TURN, radius))
  // They come and go along the tangents, and both ends have to be far from whoever looks.
  const straight = (at: Place, before: Place): readonly Place[] => STRAIGHT.map((metres) => aside(at, toward(before, at), metres))
  const comeTo = (ring: readonly Place[]): readonly Place[] => straight(ring[0]!, ring[1]!)
  const goFrom = (ring: readonly Place[]): readonly Place[] => straight(ring.at(-1)!, ring.at(-2)!)
  const nearestEnd = (ring: readonly Place[]): number => Math.min(...[comeTo(ring), goFrom(ring)].map((way) => apart(way.at(-1)!, watcher)))
  const first = random() * TURN
  const ring = Array.from({ length: TRIES }, (_, n) => ringFrom(first + (n / TRIES) * TURN)).toSorted((a, b) => nearestEnd(b) - nearestEnd(a))[0]!
  const height = Math.max(...ring.map(({ x, z }) => air.roofAt(x, z))) + between(random, ...CIRCLES.above)
  const climbs = between(random, ...CIRCLES.climbs)
  return new Track([...comeTo(ring).toReversed(), ...ring, ...goFrom(ring)].map(({ x, z }, n) => vec3(x, Math.max(height + n * climbs, air.roofAt(x, z) + 3), z)))
}
