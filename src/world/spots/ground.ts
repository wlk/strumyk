import { lerp, shareAlong, smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import { isOnCliff } from '../canyon'
import { localOf, placeIn, type Frame, type Place, type Spot } from '../site'
import { bedHeight, streamDistance } from '../stream'
import { brookAt, carved } from './brook'
import { withPath } from './path'
import { FRAMES, SCARP } from './places'
import { areaAround, isIn, type Area } from './way'

/** Ground that is raised (or, below zero, lowered) along a line: how much, and how far to its sides, metres. */
interface Rise { readonly from: Place; readonly to: Place; readonly height: number; readonly reach: number }
const mound = (a: number, b: number, height: number, reach: number): Rise => ({ from: [a, b], to: [a, b], height, reach })

const RISES: readonly { readonly frame: Frame; readonly rises: readonly Rise[] }[] = [
  // Location 6: mounds on the side of the stream and at both ends. Behind the hollow the hill goes on.
  { frame: FRAMES.hollow, rises: [
    { from: [-3.5, -3.6], to: [2.4, -4], height: 1.35, reach: 2.1 }, { from: [6.6, -0.8], to: [6.2, 3], height: 1.45, reach: 2.3 }, mound(-6.8, -0.2, 1.4, 2.5), mound(0, 0.8, -0.55, 2.5), { from: [-4, 5.4], to: [5, 5.2], height: 0.5, reach: 1.8 },
  ] },
  // Location 7: the ridge from which one looks over the bowl, and the slope behind it.
  { frame: FRAMES.bowl, rises: [
    { from: [-9, -6.2], to: [9, -6], height: 1.6, reach: 2.3 }, mound(12, -1, 1.1, 3.2), mound(-12.5, 0, 1.2, 3.2), { from: [-5, 0.3], to: [5, 0], height: -0.4, reach: 3.6 },
    { from: [-14, 11], to: [14, 11], height: 3.8, reach: 4.4 },
  ] },
  // Location 8: the slope on which the giant grew, and the pit that its roots left.
  { frame: FRAMES.giant, rises: [{ from: [-8, 6], to: [9, 5.6], height: 1.7, reach: 3.6 }, mound(-8.4, 2.3, -0.55, 1.2)] },
]

/** Beyond so many times its reach a mound cannot be noticed. */
const FADED = 2.6
const areaOf = ({ frame, rises }: (typeof RISES)[number]): Area => {
  const margin = Math.max(...rises.map(({ reach }) => reach)) * FADED
  return areaAround(rises.flatMap(({ from, to }): readonly Spot[] => [placeIn(frame, ...from), placeIn(frame, ...to)]), margin)
}
const PLACED = RISES.map((site) => ({ ...site, area: areaOf(site) }))

const riseAt = ({ from, to, height, reach }: Rise, a: number, b: number): number => {
  const t = shareAlong(from[0], from[1], to[0], to[1], a, b)
  const away = ((a - lerp(from[0], to[0], t)) ** 2 + (b - lerp(from[1], to[1], t)) ** 2) / (reach * reach)
  return away > FADED * FADED ? 0 : height * Math.exp(-away)
}

const raised = (x: number, z: number, ground: number): number => PLACED.reduce((height, { frame, rises, area }) => {
  if (!isIn(area, x, z)) return height
  const [a, b] = localOf(frame, x, z)
  return rises.reduce((sum, rise) => sum + riseAt(rise, a, b), height)
}, ground)

/**
 * Location 9: floods have cut into the slope and left a wall of sand below the roots. Metres: how thick the wall is, how high
 * the terrace in front of it lies above the bed, and how much the turf stands above the slope.
 */
const UNDERCUT = { face: 0.16, terrace: 0.72, rise: 0.035, lip: 0.3, behind: 3.4, ends: 2.2, from: 1.3 } as const
const [FIRST, LAST] = [SCARP[0]!, SCARP.at(-1)!]

/** Distance of the upper edge from the middle of the stream, and how much of the wall there is: 0 at the ends, 1 between them. */
const scarpAt = (x: number): { readonly edge: number; readonly share: number } | null => {
  if (x <= FIRST[0] || x >= LAST[0]) return null
  const n = SCARP.findIndex(([at]) => at > x)
  const [a, b] = [SCARP[n - 1]!, SCARP[n]!]
  return {
    edge: lerp(a[1], b[1], smoothstep(0, 1, (x - a[0]) / (b[0] - a[0]))) + noise2(x * 1.9, 71) * 0.12,
    share: smoothstep(FIRST[0], FIRST[0] + UNDERCUT.ends, x) * (1 - smoothstep(LAST[0] - UNDERCUT.ends, LAST[0], x)),
  }
}

const undercut = (x: number, z: number, ground: number): number => {
  const scarp = scarpAt(x)
  const distance = scarp ? streamDistance(x, z) : 0
  if (!scarp || distance < UNDERCUT.from) return ground
  const { edge, share } = scarp
  const terrace = Math.min(ground, bedHeight(x) + UNDERCUT.terrace + (distance - UNDERCUT.from) * UNDERCUT.rise + noise2(x * 1.4, z * 1.4) * 0.05)
  const slope = ground + UNDERCUT.lip * (1 - smoothstep(0, UNDERCUT.behind, distance - edge))
  const below = lerp(ground, terrace, share * smoothstep(UNDERCUT.from, UNDERCUT.from + 0.7, distance))
  return lerp(below, lerp(ground, slope, share), smoothstep(edge - UNDERCUT.face, edge + UNDERCUT.face * 0.4, distance))
}

/** The ground as rain, floods, fallen trees and feet have shaped it at the places of the photos. */
export const shapeGround = (x: number, z: number, natural: number): number => carved(x, z, withPath(x, z, undercut(x, z, raised(x, z, natural))))

/** Patches where the sand lies bare: around the sawn stump of location 3, and behind the plate of roots of location 8. */
const BARE: readonly { readonly spot: Spot; readonly reach: number }[] = [
  { spot: placeIn(FRAMES.clearing, -2, -2.2), reach: 1.15 }, { spot: placeIn(FRAMES.clearing, 5.2, -1.5), reach: 0.75 }, { spot: placeIn(FRAMES.giant, -7.9, 2.2), reach: 1.45 },
]

/** 1 on bare sand away from the water: in those patches, and on the wall of the undercut bank. */
export const bareSandAt = (x: number, z: number): number => {
  const patch = BARE.reduce((most, { spot, reach }) => {
    const away = Math.hypot(x - spot[0], z - spot[1])
    return away < reach * 1.4 ? Math.max(most, 1 - smoothstep(reach * 0.55, reach * 1.05, away + noise2(x * 2.6, z * 2.6) * 0.3)) : most
  }, 0)
  const scarp = scarpAt(x)
  if (!scarp) return patch
  const from = streamDistance(x, z) - scarp.edge
  return Math.max(patch, scarp.share * smoothstep(-0.55, -0.2, from) * (1 - smoothstep(-0.02, 0.1, from)))
}

/** Nothing grows on a path, in a brook, on bare sand or on a wall of rock: 0 where plants stand as everywhere, 1 where there is no room. */
export const barrenAt = (x: number, z: number): number => (isOnCliff(x, z, 0) ? 1 : Math.max(brookAt(x, z), bareSandAt(x, z)))

/** The edge of the undercut bank at x, as a distance from the stream; null where there is none. */
export const scarpEdge = (x: number): number | null => {
  const scarp = scarpAt(x)
  return scarp && scarp.share > 0.3 ? scarp.edge : null
}
