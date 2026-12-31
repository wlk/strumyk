import { vec3, type Vec3 } from '../core/math'
import { LANDMARKS } from './landmarks'
import { TOWER } from './site'
import { BEAVER_DAM, SOURCE_X, streamDistance, zAt } from './stream'
import { FOOTBRIDGE, JETTY, LODGE, MILL } from './structures'
import { terrainHeight } from './terrain'

/** Up or down the stream. */
export type Heading = 'up' | 'down'

/**
 * When the camera turns to a sight and when it lets go of it, in metres before it passes it: `from` and `full` while it turns there, `until` and `gone`
 * while it turns away. Below zero it has passed it.
 */
export interface Turning { readonly from: number; readonly full: number; readonly until: number; readonly gone: number }

/** Something beside the way that the camera turns to. */
export interface TourSight {
  /** What the player reads meanwhile. */
  readonly name: string
  /** Metres from the middle of the stream, + is the right bank, and above the ground there. */
  readonly distance: number
  readonly up: number
  /** The camera passes it this fast, m/s. */
  readonly speed: number
  /** For what is large and looked at for long, on both ways. Everything else is turned to in one and the same way (`gaze.ts`). */
  readonly turning?: Readonly<Record<Heading, Turning>>
  /** Seen on this way only: on the other one the camera is busy with something larger there. */
  readonly only?: Heading
}

/** A place that a flight along the stream comes through. */
export interface TourStop {
  readonly x: number
  /** Where the camera is then: metres from the middle of the stream, and above whatever lies below it. */
  readonly pass: number
  readonly lift: number
  /** What there is to see, or null where the way only bends. */
  readonly sight: TourSight | null
}
export type Sight = TourStop & { readonly sight: TourSight }
export const isSight = (stop: TourStop): stop is Sight => stop.sight !== null

/** The way begins or bends here, with nothing to look at. */
const past = (x: number, pass: number, lift: number): TourStop => ({ x, pass, lift, sight: null })
type Extra = Pick<TourSight, 'turning' | 'only'>
const see = (name: string, x: number, distance: number, up: number, pass: number, lift: number, speed: number, extra: Extra = {}): TourStop =>
  ({ x, pass, lift, sight: { name, distance, up, speed, ...extra } })
/** A place of the map, under the name that the map gives it. */
const mark = (id: string, up: number, pass: number, lift: number, speed: number, extra: Extra = {}): TourStop => {
  const found = LANDMARKS.find((landmark) => landmark.id === id)
  if (!found) throw new Error(`The tour names a place that the map does not have: ${id}`)
  return see(found.name, found.x, streamDistance(found.x, found.z), up, pass, lift, speed, extra)
}

/**
 * From the lake up to the spring, against the water: so every fall is seen from below, where it looks like one. The way back
 * leads through the same stops the other way round. The camera meets the stream at nearly every stop and goes the short way between
 * them, and mostly it only turns its head to what lies beside it.
 *
 * It rises and sinks from stop to stop: what lies flat is seen from above, and what stands up or is small from close to the ground. The
 * heights are measured: from each of them more of the place is free of trunks and leaves than from any other.
 *
 * From the stream one sees little of the mountain. So the camera leaves the water there, climbs over its foot, where nothing is left between the two, and
 * comes down again. Before that it passes the ruins on the side of their door.
 */
export const TOUR: readonly TourStop[] = [
  past(JETTY.x + 17, -2, 5.4),
  see('The lake', JETTY.x, (JETTY.reach[0] + JETTY.reach[1]) / 2, 0.6, -1.6, 4.2, 4.7),
  past(616, 0, 2.4),
  mark('fallenGiant', 0.8, 0.5, 4.6, 4.7),
  mark('beechHollow', 1, 0.8, 1.9, 4.7),
  see('The islands', 482, 0.4, 1.6, 2.5, 4.8, 5.5),
  see('Boulders and rapids', 411, 0, 0.2, 2.6, 1.8, 5),
  mark('poles', 0.6, 3.4, 2.6, 5),
  see('The old mill', (MILL.from + MILL.to) / 2, (MILL.reach[0] + MILL.reach[1]) / 2 - 1, 1.1, -2.6, 2, 4),
  mark('bentBough', 1.2, 3.2, 5.6, 5),
  see('The meadow', 219, 7.4, 5, -2, 5.6, 5.9),
  mark('shelter', 0.9, 1.2, 1.8, 4.7),
  mark('pond', 0, 0, 3.4, 5.5),
  see('The ruins of a tower', TOWER.x, streamDistance(TOWER.x, TOWER.z), 4, 3.6, 5.6, 3.6, { turning: { up: { from: 46, full: 28, until: 2, gone: -7 }, down: { from: 42, full: 26, until: 4, gone: -9 } } }),
  past(71, 2, 3.4),
  past(60, 8, 5),
  see('The mountain', 45, 42, -4, 19, 4.6, 3.4, { turning: { up: { from: 42, full: 28, until: 14, gone: -26 }, down: { from: 34, full: 20, until: 0, gone: -27 } } }),
  mark('trunkBridge', 0.7, 16, 4.4, 4.7, { only: 'down' }),
  mark('roots', 0.6, 8, 3, 4.2, { only: 'down' }),
  past(-2, 1, 2.2),
  mark('lowerFalls', 0.1, 0.2, 2.6, 4.2),
  mark('upperFalls', 0.1, -0.4, 4.4, 4.2),
  see('The footbridge', FOOTBRIDGE.x, 0, 1.2, 0.8, 4.4, 3.8),
  // The pale trunk lies too close behind it: the camera would turn away from the bridge before anybody has seen it.
  mark('sideBrook', 0.2, 2.8, 2, 4.7),
  see('Beaver dam', BEAVER_DAM.x, 0, 0.5, -0.8, 5, 4.2),
  see('Beaver lodge', LODGE.x, LODGE.distance, 1.1, 2.6, 2, 4.2),
  see('The cascades', -297.4, 0, 0.7, -0.6, 4.8, 4),
  // Low enough between the walls to look up at them.
  mark('canyon', 4.5, 0.4, 3, 4.2),
  see('The fen', -428, 1.5, 3, 1.4, 5.2, 5.5),
  see('The spring', SOURCE_X, 0, 0.25, 0, 1.7, 3.2),
]

/** The point that the camera looks at. */
export const sightPlace = ({ x, sight }: Sight): Vec3 => {
  const z = zAt(x, sight.distance)
  return vec3(x, terrainHeight(x, z) + sight.up, z)
}
