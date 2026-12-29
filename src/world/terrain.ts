import { fbm2, noise2 } from '../core/noise'
import { clamp01, lerp, smoothstep } from '../core/math'
import { isNearCanyon, withCanyon } from './canyon'
import { landShare } from './land/land'
import { Net } from './land/net'
import { landHeight } from './land/trail'
import { flattened, mireAt } from './mires'
import { firstHeight, naturalHeight } from './naturalGround'
import { createSite, isIndoors, onTrail } from './site'
import type { Area } from './spots/way'
import { bareSandAt, shapeGround } from './spots/ground'
import { brookAt } from './spots/brook'
import { wornAt } from './spots/path'
import { fenWeight, halfWidth, islandHeight, meadowWeight, outerBank, pondWeight, ravineWeight, SOURCE_X, streamDistance, WORLD } from './stream'
import { fallenEarthAt, hollowDepth } from './uprooted'

/** The ground with the places of the photos, before deep mud wore some banks down and torn-out trees left hollows. */
const unwornHeight = (x: number, z: number): number => shapeGround(x, z, naturalHeight(x, z))
const wornHeight = (x: number, z: number, unworn: number): number => flattened(x, z, unworn) - hollowDepth(x, z)
const site = createSite((x, z) => wornHeight(x, z, unwornHeight(x, z)))
/** The ground as it was laid out along the stream. Whatever lies there was strewn over it before there was any land beside the valley, so that the land changes nothing. */
export const valleyGround = site.height
/** How far the ground came down at a place since the first walks were saved, by deep mud or below a torn-out tree, metres. */
export const wornDownAt = (x: number, z: number): number => {
  const height = unwornHeight(x, z)
  return height - wornHeight(x, z, height)
}
/** The ground before the places of the photos were shaped and falls near the spring were worn down. Loose things are strewn over it, so that all this changes nothing in the rest of the forest. */
export const unshapedHeight = createSite(firstHeight).height
/** Height of the ground in the tower. */
export const SITE_LEVEL = site.level
/** The ground in the valley, and the land that goes on beside it. */
const openHeight = (x: number, z: number): number => {
  const share = landShare(x, z)
  if (share === 1) return landHeight(x, z)
  return share === 0 ? site.height(x, z) : lerp(site.height(x, z), landHeight(x, z), share)
}
/** The same with the canyon, before it became a net of triangles. Three times quicker for slopes, but nothing may stand on it. */
export const wholeHeight = (x: number, z: number): number => withCanyon(x, z, openHeight(x, z))
const net = new Net(wholeHeight)
/** So far from the axis of the world the ground turns into the net of the land, metres: outside of the grid for water and digging there is nothing else. */
const JOIN = { from: 11, to: WORLD.halfZ } as const
/** The one source of truth for the ground: mesh, collider and water bed all sample it. */
export const terrainHeight = (x: number, z: number): number => {
  const share = smoothstep(JOIN.from, JOIN.to, Math.abs(z))
  if (share === 1) return net.heightAt(x, z)
  return share === 0 ? wholeHeight(x, z) : lerp(wholeHeight(x, z), net.heightAt(x, z), share)
}
/** The ground on which loose things along the stream lie: as it was laid out there, but with the walls of the canyon, on which nothing stays. */
export const strewnGround = (x: number, z: number): number => (isNearCanyon(x) ? terrainHeight(x, z) : valleyGround(x, z))
/** So far behind the rock of the canyon the ground is drawn: more than its widest mesh, so that it never comes through. Metres. */
const BEHIND_ROCK = 1.1
/** The ground as it is drawn. It is the very same everywhere but at the walls of the canyon, which have a skin of rock: see cliffs.ts. */
export const drawnHeight = (x: number, z: number): number => {
  const share = smoothstep(JOIN.from, JOIN.to, Math.abs(z))
  if (share === 1 || !isNearCanyon(x)) return terrainHeight(x, z)
  return lerp(withCanyon(x, z, openHeight(x, z), BEHIND_ROCK), net.heightAt(x, z), share)
}
/** Work out the heights of a part of the land before many of them are asked for, in small portions. */
export const prepareLand = (area: Area): Generator<void> => net.prepare(area)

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
  /** What the litter is made of, see litterKinds.ts: 0 = red-brown as at location 1, 1 = pale and orange as at location 2. */
  readonly litter: number
  /** In the bed silt and rotting leaves on the sand, beside it wet mud, which is soil too. More than `SHALLOW_MUD` only where it is deep, see mires.ts. */
  readonly mud: number
  /** Leaves that feet have trodden into the earth, which is soil too. */
  readonly trodden: number
  /** Short grass. It counts as moss too. */
  readonly turf: number
}

/** Ordinary mud is no more than this. */
export const SHALLOW_MUD = 0.7
/**
 * How far mud reaches from the water, metres: beside slow and beside fast water. Along the stream it comes and goes, more of it
 * on the inner sides of bends: a dark strip of one width along both banks would look drawn.
 */
const MUDDY = { slow: 1.15, fast: 0.35, least: 0.12, length: 3.4 } as const
/** No mud lies further from the water than this, metres: its edge is ragged by less than two thirds. */
const NO_MUD = MUDDY.slow * 1.65
/** Silt on the bed: this much lies there in fast water, and so much more along its edges, where the current is weak. */
const SILT = { fast: 0.08, edges: 0.3 } as const

/** Where the water is slow, it lets go of what it carries. */
const mudAt = (x: number, side: number, fromWater: number, width: number, ragged: number): number => {
  if (fromWater > NO_MUD) return 0
  const slow = Math.max(1 - ravineWeight(x), pondWeight(x))
  const silt = SHALLOW_MUD * Math.min(1, lerp(SILT.fast, 0.85, slow) + SILT.edges * smoothstep(-0.7 * width, 0, fromWater) + ragged * 0.4)
  const patch = smoothstep(-0.3, 0.55, noise2(x / MUDDY.length, side * 9) - 0.35 * outerBank(x, side))
  const reach = lerp(MUDDY.fast, MUDDY.slow, slow) * lerp(MUDDY.least, 1, patch) * (1 + ragged * 2.5)
  const beside = lerp(0.45, SHALLOW_MUD, slow) * (1 - smoothstep(reach * 0.35, reach, fromWater))
  return clamp01(lerp(silt, beside, smoothstep(-0.05, 0.2, fromWater)))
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
  const deep = mireAt(x, z)
  const sand = Math.max(bed, bareSandAt(x, z) * (0.85 + ragged)) * (1 - deep)
  const bare = smoothstep(0.34, 0.5, fbm2(x * 0.55 + 40, z * 0.55, 3)) * (1 - smoothstep(4, 9, a))
  const nearBank = 1 - smoothstep(0.4, 1.8, Math.abs(a - width - 0.6))
  const moss = smoothstep(0.3, 0.55, fbm2(x * 0.6 - 20, z * 0.6 + 11, 3)) * (0.25 + 0.75 * nearBank) * (1 - sand) * (1 - 0.85 * steep)
  const fen = fenWeight(x) * (1 - smoothstep(6, 12, a))
  const meadow = meadowWeight(x)
  const grass = meadow === 0 ? 0 : meadow * smoothstep(-0.55, -0.1, fbm2(x * 0.25, z * 0.25 + 30, 3))
  // Moss carpets in the fen, and here and there black mud between them.
  const green = Math.max(fen === 0 ? 0 : fen * smoothstep(-0.25, 0.3, fbm2(x * 0.4 + 7, z * 0.4, 3)), grass)
  const boggy = fen === 0 ? 0 : fen * smoothstep(0.2, 0.36, fbm2(x * 0.8 - 31, z * 0.8 + 5, 3))
  // Trodden earth on the trail to the tower and in it, and on the path across the slope.
  const trodden = clamp01(Math.max(onTrail(x, z) * (0.8 + ragged), wornAt(x, z) * (0.9 + ragged)))
  const worn = Math.max(trodden, isIndoors(x, z) ? 0.85 : 0)
  const mud = Math.max(Math.max(mudAt(x, distance < 0 ? -1 : 1, a - width, width, ragged), boggy * (1 - bed) * SHALLOW_MUD) * (1 - dry), deep)
  const muddy = Math.max(mud * smoothstep(0.35, 0.65, mud), deep)
  const torn = fallenEarthAt(x, z)
  return {
    sand,
    soil: clamp01(Math.max(steep, bare * 0.8, worn, muddy * 0.9, deep, torn) * (1 - sand)),
    moss: clamp01(Math.max(moss * 0.9, green * 0.85 * (1 - sand) * (1 - 0.7 * steep)) * (1 - 0.8 * boggy)) * (1 - worn) * (1 - deep) * (1 - torn),
    litter: clamp01(1 - ravineWeight(x) + fbm2(x * 0.3, z * 0.3, 2) * 0.9),
    mud,
    trodden,
    turf: clamp01(grass),
  }
}
