import type { Spot } from './site'
import { faintTrail, trampled } from './spots/tread'
import { areaAround, isIn } from './spots/way'

/**
 * Ways to what people built at the water: a footbridge or a jetty to which no trail leads looks as if it had been dropped there.
 * They only show on the ground, which stays as high as it was, and wind between what grew there already: whatever asks where trees
 * may stand must not know of them. Whoever moves one has to look for room again, the tests say what is in the way.
 */

/**
 * From the feeder down into the dry gully, out of its mouth and along the bank above the falls to the left end of the footbridge.
 * On the other side the path of location 11 goes on, so that one can walk in a circle.
 */
export const TO_FOOTBRIDGE: readonly Spot[] = [
  [-7.7, -31.7], [-10.2, -30.5], [-12.2, -28.6], [-14.7, -27.2], [-17.1, -25.8], [-19.4, -24.3], [-22.2, -24.4], [-24.9, -23.6], [-26.8, -21.2], [-28.2, -18.4],
  [-30.5, -16.9], [-33.1, -15.8], [-35.4, -14.2], [-37.8, -12.9], [-39.3, -10.5], [-41.1, -8.4], [-43.5, -7.1], [-46.2, -6.5], [-49, -6.2], [-51.8, -6.1],
  [-54.6, -5.8], [-57.3, -5.4], [-59.5, -3.7], [-62.1, -2.6], [-64.7, -2.4], [-66.8, -4.2], [-69.4, -4.9], [-71.9, -3.8],
]

/** From the hollow beech around a fallen trunk, and along the shore of the lake to the jetty. */
export const TO_JETTY: readonly Spot[] = [
  [566.2, -4.3], [569, -5.2], [572.4, -6.2], [575, -7.7], [577.2, -9.9], [579, -12.2], [580.9, -14.6], [583.5, -15.5], [585.7, -13.5], [587.9, -11.4],
  [590.1, -9.4], [592.5, -7.5], [595.4, -7.5], [598.1, -8.8], [600.6, -10.3], [603.4, -12.3], [606.3, -12.1], [609.2, -12.9], [611.8, -14.2], [614.6, -16.1],
  [617.2, -14.9], [620.2, -14.1], [623.2, -14.2], [626.2, -14.7], [629.2, -14.4], [632.1, -14.1], [635.8, -13.8], [638.1, -12.8], [640.9, -12.2],
]

/** In front of the planks, where everybody steps up and down, the ground is trodden: metres. The far end of the footbridge is one of these places as well. */
const LANDING = { bare: 0.4, grown: 1.3 } as const
const FAR_END: Spot = [-72, 3]

/** How bare the ground gets there, 0..1: more often walked than the trail to the feeder. */
const WORN = 0.95
/** A trail with the landing at its end, and others that belong to it. Most of the forest is far from all of them, and is asked about a million times while it grows. */
const trailTo = (corners: readonly Spot[], ...others: readonly Spot[]): ((x: number, z: number) => number) => {
  const landings = [corners.at(-1)!, ...others]
  const [trail, area] = [faintTrail(corners), areaAround([...corners, ...others], LANDING.grown)]
  return (x, z) => (isIn(area, x, z) ? Math.max(trail(x, z), ...landings.map(([lx, lz]) => trampled(Math.hypot(x - lx, z - lz), LANDING))) : 0)
}
const [toFootbridge, toJetty] = [trailTo(TO_FOOTBRIDGE, FAR_END), trailTo(TO_JETTY)]

/** 1 where the ground is bare, 0 where nobody walks. */
export const wornOnTrails = (x: number, z: number): number => WORN * Math.max(toFootbridge(x, z), toJetty(x, z))
