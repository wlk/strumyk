import { clamp, lerp, smoothstep } from '../core/math'
import { fbm2 } from '../core/noise'
import { isOnCliff } from './canyon'
import { isIndoors, leafShare } from './site'
import { brookAt } from './spots/brook'
import { wornAt } from './spots/path'
import { halfWidth, meadowWeight, streamDistance } from './stream'
import { terrainHeight, terrainMasks } from './terrain'

/** Nowhere do fallen leaves lie deeper than this by themselves, metres. */
export const DEEPEST = 0.15
/** Leaves this deep hide the sole of a boot, metres: they rustle, and a kick throws them up. */
export const DEEP = 0.045

/**
 * Everywhere in the forest, more where the wind left them, and more again in hollows and at the foot of banks. A few single
 * leaves lie even on bare earth. Metres.
 */
const LITTER = { usual: 0.036, drifts: 0.075, hollows: 0.07, single: 0.007 } as const
/** Drifts are about this long, metres, and begin and end at these values of the noise. */
const DRIFT = { size: 2.6, from: -0.02, to: 0.34 } as const
/** A place that lies this much below the ground around it is a hollow, metres, and how far around counts. */
const HOLLOW = { depth: 0.13, around: 0.8 } as const
/** Toward the water leaves get fewer, metres from its edge. Those in it do not lie loose. */
const SHORE = { edge: 0.05, full: 0.7 } as const
/** The wind takes them off bare earth and sand. Moss and short grass keep few. */
const BARE = { from: 0.2, to: 0.65 } as const
const MOSS_KEEPS = 0.3
const MEADOW_KEEPS = 0.1

/** How far the ground around a place is above it, metres. Below zero on a rise. */
const hollowAt = (x: number, z: number): number => {
  const r = HOLLOW.around
  return (terrainHeight(x + r, z) + terrainHeight(x - r, z) + terrainHeight(x, z + r) + terrainHeight(x, z - r)) / 4 - terrainHeight(x, z)
}

/** What the wind and the shape of the ground make of it, metres. */
const lyingAt = (x: number, z: number): number => {
  const drift = smoothstep(DRIFT.from, DRIFT.to, fbm2(x / DRIFT.size + 13, z / DRIFT.size - 7, 3))
  const hollow = clamp(hollowAt(x, z) / HOLLOW.depth, -1, 1)
  return clamp(LITTER.usual + LITTER.drifts * drift + LITTER.hollows * hollow, LITTER.usual * 0.35, DEEPEST)
}

/** Shares of the leaves that go where people walk along the slope, and where the side brook runs. */
const GONE = { path: 0.85, brook: 0.93 } as const
/** Ground that rises more than this for every metre holds no leaf: it slides down there. */
export const TOO_STEEP = 1.3
/** Share of the loose leaves that stay where they fell. */
export const stayingShare = (x: number, z: number): number => (isOnCliff(x, z, 0) ? 0 : leafShare(x, z) * (1 - GONE.path * wornAt(x, z)) * (1 - GONE.brook * brookAt(x, z)))

/** How deep fallen leaves lie at the end of autumn where nobody has disturbed them, metres. */
export const litterDepth = (x: number, z: number): number => {
  const fromWater = Math.abs(streamDistance(x, z)) - halfWidth(x)
  if (fromWater < SHORE.edge || isIndoors(x, z)) return 0
  const { sand, soil, moss } = terrainMasks(x, z)
  const covered = smoothstep(SHORE.edge, SHORE.full, fromWater) * (1 - smoothstep(BARE.from, BARE.to, Math.max(sand, soil)))
  const depth = Math.max(LITTER.single, covered === 0 ? 0 : covered * lyingAt(x, z))
  return depth * stayingShare(x, z) * (1 - (1 - MOSS_KEEPS) * moss) * (1 - (1 - MEADOW_KEEPS) * meadowWeight(x))
}

/** Metres between the places where `litterOver` looks. */
const LOOK_EVERY = 0.5
/**
 * How deep they lie on a piece of ground, for its picture: that has so many points that each of them only gets what lies between the nearest
 * places where it was looked up. Those are the same for every piece, so that neighbours agree at their border.
 */
export const litterOver = (minX: number, maxX: number, [minZ, maxZ]: readonly [number, number]): ((x: number, z: number) => number) => {
  const [firstX, firstZ] = [Math.floor(minX / LOOK_EVERY), Math.floor(minZ / LOOK_EVERY)]
  const columns = Math.ceil(maxZ / LOOK_EVERY) - firstZ + 2
  const known = new Float32Array((Math.ceil(maxX / LOOK_EVERY) - firstX + 2) * columns).fill(NaN)
  // Only when somebody asks: all at once would hold up the picture.
  const at = (r: number, k: number): number => {
    const c = r * columns + k
    if (Number.isNaN(known[c]!)) known[c] = litterDepth((firstX + r) * LOOK_EVERY, (firstZ + k) * LOOK_EVERY)
    return known[c]!
  }
  return (x, z) => {
    const [fr, fk] = [x / LOOK_EVERY - firstX, z / LOOK_EVERY - firstZ]
    const [r, k] = [Math.floor(fr), Math.floor(fk)]
    return lerp(lerp(at(r, k), at(r, k + 1), fk - k), lerp(at(r + 1, k), at(r + 1, k + 1), fk - k), fr - r)
  }
}
