import { fbm2, noise2 } from '../core/noise'
import { clamp01, smoothstep } from '../core/math'
import { naturalHeight } from './naturalGround'
import { createSite, isIndoors, onTrail } from './site'
import { bareSandAt, shapeGround } from './spots/ground'
import { brookAt } from './spots/brook'
import { wornAt } from './spots/path'
import { fenWeight, halfWidth, islandHeight, meadowWeight, ravineWeight, SOURCE_X, streamDistance } from './stream'

const site = createSite((x, z) => shapeGround(x, z, naturalHeight(x, z)))
/** The ground before the places of the photos were shaped. Loose things are strewn over it, so that those places change nothing in the rest of the forest. */
export const unshapedHeight = createSite(naturalHeight).height
/** Height of the ground in the tower. */
export const SITE_LEVEL = site.level
/** The one source of truth for the ground: mesh, collider and water bed all sample it. */
export const terrainHeight = site.height

export const terrainNormal = (x: number, z: number, e = 0.12): readonly [number, number, number] => {
  const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z)
  const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e)
  const l = Math.hypot(dx, 2 * e, dz)
  return [-dx / l, (2 * e) / l, -dz / l]
}

export interface TerrainMasks {
  /** Stream bed. */
  readonly sand: number
  /** Bare earth on eroded banks. */
  readonly soil: number
  readonly moss: number
  /** 0 = red-brown litter of location 1, 1 = orange litter of location 2. */
  readonly litter: number
}

export const terrainMasks = (x: number, z: number, normalY = terrainNormal(x, z)[1]): TerrainMasks => {
  const distance = streamDistance(x, z)
  const a = Math.abs(distance)
  const width = halfWidth(x)
  const ragged = noise2(x * 2.3, z * 2.3) * 0.16 + noise2(x * 7, z * 7) * 0.08
  const steep = 1 - smoothstep(0.62, 0.84, normalY + ragged * 0.4)
  const dry = Math.max(smoothstep(0.12, 0.3, islandHeight(x, distance)), smoothstep(SOURCE_X, SOURCE_X - 0.5, x))
  const brook = brookAt(x, z)
  const bed = Math.max((1 - smoothstep(width - 0.04, width + 0.2, a + ragged)) * (1 - steep) * (1 - dry), brook)
  const sand = Math.max(bed, bareSandAt(x, z) * (0.85 + ragged))
  const bare = smoothstep(0.34, 0.5, fbm2(x * 0.55 + 40, z * 0.55, 3)) * (1 - smoothstep(4, 9, a))
  const nearBank = 1 - smoothstep(0.4, 1.8, Math.abs(a - width - 0.6))
  const moss = smoothstep(0.3, 0.55, fbm2(x * 0.6 - 20, z * 0.6 + 11, 3)) * (0.25 + 0.75 * nearBank) * (1 - sand) * (1 - 0.85 * steep)
  // Moss carpets in the fen; in the meadow short grass, which looks the same from above.
  const green = Math.max(fenWeight(x) * smoothstep(-0.25, 0.3, fbm2(x * 0.4 + 7, z * 0.4, 3)) * (1 - smoothstep(6, 12, a)), meadowWeight(x) * smoothstep(-0.55, -0.1, fbm2(x * 0.25, z * 0.25 + 30, 3)))
  // Trodden earth on the trail to the tower and in it, and on the path across the slope.
  const trodden = Math.max(onTrail(x, z) * (0.8 + ragged), wornAt(x, z) * (0.9 + ragged), isIndoors(x, z) ? 0.85 : 0)
  return {
    sand,
    soil: clamp01(Math.max(steep, bare * 0.8, trodden) * (1 - sand)),
    moss: clamp01(Math.max(moss * 0.9, green * 0.85 * (1 - sand) * (1 - 0.7 * steep))) * (1 - clamp01(trodden)),
    litter: clamp01(1 - ravineWeight(x) + fbm2(x * 0.3, z * 0.3, 2) * 0.9),
  }
}
