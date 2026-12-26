import { fbm2, noise2 } from '../core/noise'
import { clamp01, lerp, smoothstep } from '../core/math'
import { createSite, isIndoors, onTrail } from './site'
import {
  bankHeight, barHeight, BED_HOLLOW, bedHeight, fenWeight, gorgeWeight, halfWidth, islandHeight, meadowWeight, openWeight, outerBank, pondWeight, ravineWeight, SOURCE_X, streamDistance, valleyHeight,
} from './stream'

/** Zero before the start, then bends smoothly into a straight slope. */
const ramp = (t: number, softness: number): number => (t <= 0 ? 0 : (t * t) / (t + softness))
/** Straight slope that rounds off into a hill top. */
const crest = (rise: number, top: number): number => top * (1 - Math.exp(-rise / top))

const hillside = (x: number, distance: number, ravine: number): number => {
  const a = Math.abs(distance)
  const wobble = noise2(x * 0.07, distance > 0 ? 3 : 60)
  const wide = openWeight(x) * 15
  if (distance > 0) {
    // Location 1: steep leaf-covered slope right behind the bank. Location 2: open floodplain.
    const steep = crest(ramp(a - 1.9 - wobble * 0.7, 1.6) * 0.5, 8.5)
    const open = crest(ramp(a - 13 - wide - wobble * 3, 6) * 0.16, 5)
    return lerp(open, steep, ravine)
  }
  const terrace = crest(ramp(a - 5.2 - wobble * 1.8, 3) * 0.36, 7.5)
  const hill = crest(ramp(a - 9.2 - pondWeight(x) * 3 - wide - wobble * 1.4, 2.4) * 0.5, 7)
  // The gorge closes in from the left as well.
  const wall = crest(ramp(a - 2.4 - wobble * 0.8, 1.8) * 0.52, 8)
  return lerp(lerp(hill, terrace, ravine), wall, gorgeWeight(x))
}

/** The valley ends in a rocky slope above the source. */
const headwall = (x: number, z: number): number => crest(ramp(SOURCE_X - 0.7 - x + noise2(z * 0.35, 5) * 0.8, 1.1) * 0.72, 10)

/** The ground before anybody built on it. */
const naturalHeight = (x: number, z: number): number => {
  const ravine = ravineWeight(x)
  const raw = streamDistance(x, z)
  const side = raw >= 0 ? 1 : -1
  const width = halfWidth(x)
  // Crumbled, irregular bank line.
  const crumble = (noise2(x * 1.7, z * 1.7) * 0.13 + noise2(x * 5, z * 5) * 0.04) * lerp(0.5, 1, ravine)
  const a = Math.max(0, Math.abs(raw) + crumble * smoothstep(width * 0.6, width * 1.4, Math.abs(raw)))
  const outer = outerBank(x, side)
  const bankRun = lerp(lerp(1.5, 0.5, outer), lerp(2.6, 0.34, smoothstep(0.1, 0.75, outer)), ravine)
  const t = clamp01((a - width) / bankRun)
  const channel = smoothstep(SOURCE_X - 0.9, SOURCE_X - 0.1, x)
  const bank = bankHeight(x) * channel * lerp(t * t * (3 - 2 * t), 1 - (1 - t) ** 1.7, outer * ravine)
  const dish = a < width ? -BED_HOLLOW * channel * (1 - (a / width) ** 2) : 0
  // Steps in the bed fade out beside the water; dams reach from bank to bank.
  const beside = smoothstep(width + 0.1, width + 2.2, a)
  const base = lerp(bedHeight(x) - barHeight(x, 0), valleyHeight(x), beside) + barHeight(x, side * a)
  const away = smoothstep(width + 0.2, width + 2.4, a)
  const floor = fbm2(x * 0.13, z * 0.13, 3) * 0.5 * away * lerp(0.35, 1, ravine) + fbm2(x * 0.8, z * 0.8, 3) * 0.11 * away
  const rough = noise2(x * 3.1, z * 3.1) * 0.018 * (0.35 + away)
  return base + dish + bank + islandHeight(x, side * a) + headwall(x, z) + ramp(a - width - bankRun, 0.5) * 0.045 + hillside(x, side * a, ravine) + floor + rough
}

const site = createSite(naturalHeight)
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
  const sand = (1 - smoothstep(width - 0.04, width + 0.2, a + ragged)) * (1 - steep) * (1 - dry)
  const bare = smoothstep(0.34, 0.5, fbm2(x * 0.55 + 40, z * 0.55, 3)) * (1 - smoothstep(4, 9, a))
  const nearBank = 1 - smoothstep(0.4, 1.8, Math.abs(a - width - 0.6))
  const moss = smoothstep(0.3, 0.55, fbm2(x * 0.6 - 20, z * 0.6 + 11, 3)) * (0.25 + 0.75 * nearBank) * (1 - sand) * (1 - 0.85 * steep)
  // Moss carpets in the fen; in the meadow short grass, which looks the same from above.
  const green = Math.max(fenWeight(x) * smoothstep(-0.25, 0.3, fbm2(x * 0.4 + 7, z * 0.4, 3)) * (1 - smoothstep(6, 12, a)), meadowWeight(x) * smoothstep(-0.55, -0.1, fbm2(x * 0.25, z * 0.25 + 30, 3)))
  // Trodden earth on the trail to the tower and in it.
  const trodden = Math.max(onTrail(x, z) * (0.8 + ragged), isIndoors(x, z) ? 0.85 : 0)
  return {
    sand,
    soil: clamp01(Math.max(steep, bare * 0.8, trodden) * (1 - sand)),
    moss: clamp01(Math.max(moss * 0.9, green * 0.85 * (1 - sand) * (1 - 0.7 * steep))) * (1 - clamp01(trodden)),
    litter: clamp01(1 - ravineWeight(x) + fbm2(x * 0.3, z * 0.3, 2) * 0.9),
  }
}
