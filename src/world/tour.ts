import { vec3, type Vec3 } from '../core/math'
import { LANDMARKS } from './landmarks'
import { TOWER } from './site'
import { BEAVER_DAM, SOURCE_X, streamDistance, zAt } from './stream'
import { FOOTBRIDGE, JETTY, LODGE, MILL } from './structures'
import { terrainHeight } from './terrain'

/** Something beside the way that the camera turns to. */
export interface TourSight {
  /** What the player reads meanwhile. */
  readonly name: string
  /** Metres from the middle of the stream, + is the right bank, and above the ground there. */
  readonly distance: number
  readonly up: number
  /** The camera passes it this fast, m/s. */
  readonly speed: number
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
const see = (name: string, x: number, distance: number, up: number, pass: number, lift: number, speed: number): TourStop =>
  ({ x, pass, lift, sight: { name, distance, up, speed } })
/** A place of the map, under the name that the map gives it. */
const mark = (id: string, up: number, pass: number, lift: number, speed: number): TourStop => {
  const found = LANDMARKS.find((landmark) => landmark.id === id)
  if (!found) throw new Error(`The tour names a place that the map does not have: ${id}`)
  return see(found.name, found.x, streamDistance(found.x, found.z), up, pass, lift, speed)
}

/**
 * From the lake up to the spring, against the water: so every fall is seen from below, where it looks like one. The way back
 * leads through the same stops the other way round. The camera meets the stream at every stop and goes the short way between
 * them, and only turns its head to what lies beside it.
 */
export const TOUR: readonly TourStop[] = [
  past(JETTY.x + 17, -2, 3.2),
  see('The lake', JETTY.x, (JETTY.reach[0] + JETTY.reach[1]) / 2, 0.6, -1.6, 3, 4.7),
  mark('fallenGiant', 0.8, 2.6, 2.6, 4.7),
  mark('beechHollow', 1, -2.4, 2.8, 4.7),
  see('The islands', 482, 0.4, 1.6, 2.5, 2.3, 5.5),
  see('Boulders and rapids', 411, 0, 0.2, 0.5, 2.1, 5),
  mark('poles', 0.6, 2.4, 2.4, 5),
  see('The old mill', (MILL.from + MILL.to) / 2, (MILL.reach[0] + MILL.reach[1]) / 2 - 1, 1.1, -1.4, 2.4, 4),
  mark('bentBough', 1.2, 3.6, 3.6, 5),
  see('The meadow', 219, 7.4, 5, -2, 4.2, 5.9),
  mark('shelter', 0.9, 3.4, 2.6, 4.7),
  mark('pond', 0, -1, 3, 5.5),
  see('The ruins of a tower', TOWER.x, streamDistance(TOWER.x, TOWER.z), 3.4, 1.6, 2.9, 4),
  mark('oaks', 3.2, -0.8, 2.6, 5),
  see('The mountain', 54, 14, 9, -0.6, 2.6, 4.2),
  mark('trunkBridge', 0.7, 0, 2.2, 4.7),
  mark('roots', 0.6, -0.8, 2, 4.2),
  mark('lowerFalls', 0.1, 0.4, 1.9, 4.2),
  mark('upperFalls', 0.1, -0.4, 1.9, 4.2),
  mark('paleTrunk', 0.8, -0.5, 2.3, 4.7),
  see('The footbridge', FOOTBRIDGE.x, 0, 1.2, 0, 2.2, 4.2),
  mark('sideBrook', 0.2, 1.2, 2.4, 4.7),
  see('Beaver dam', BEAVER_DAM.x, 0, 0.5, 0.6, 2.3, 4.2),
  see('Beaver lodge', LODGE.x, LODGE.distance, 1.1, 2.6, 2.5, 4.2),
  see('The cascades', -297.4, 0, 0.7, 0.5, 2.3, 4),
  // Between the walls, low enough to look up at them.
  mark('canyon', 4.5, 0.6, 2.6, 4.2),
  see('The fen', -428, 1.5, 3, -0.8, 2.5, 5.5),
  see('The spring', SOURCE_X, 0, 0.25, 0, 1.5, 3.2),
]

/** The point that the camera looks at. */
export const sightPlace = ({ x, sight }: Sight): Vec3 => {
  const z = zAt(x, sight.distance)
  return vec3(x, terrainHeight(x, z) + sight.up, z)
}
