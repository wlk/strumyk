import { collect } from '../../core/cells'
import { lerp } from '../../core/math'
import { BOULDER_SIZE } from '../../world/aside'
import type { Layout } from '../../world/layout'
import { bankHeight, bedHeight } from '../../world/stream'
import { terrainHeight } from '../../world/terrain'
import { evened, raised } from './rows'

/** Something to fly over: the top of a log, a rail or a boulder, and how wide it is. */
interface Top { readonly x: number; readonly z: number; readonly y: number; readonly reach: number }
/** Everything that lies on the ground, by the metre of the stream it lies at. */
export type Tops = ReadonlyMap<number, readonly Top[]>

/** Whatever lies within so many metres counts as below the camera. */
const BELOW = 1.5
/** Logs are looked at every so many metres of their length. */
const ALONG = 0.5
/** No boulder and no log is wider than this, metres. */
const WIDEST = 1.5
/**
 * The floor is raised to the highest thing within `reach` metres along the way, and then evened out twice over
 * `even` metres. Their sum is the reach: so the result never lies below anything, and has no step and no kink.
 */
const FLOOR = { reach: 5, even: [3, 2] } as const

/** Every log, stick, rail and boulder as places to fly over. */
export const topsOf = ({ wood, boulders }: Layout): Tops => {
  const cells = new Map<number, Top[]>()
  const add = (top: Top): void => collect(cells, Math.floor(top.x), top)
  for (const { nodes } of wood) for (let n = 1; n < nodes.length; n++) {
    const [a, b] = [nodes[n - 1]!, nodes[n]!]
    const parts = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / ALONG))
    for (let part = n === 1 ? 0 : 1; part <= parts; part++) {
      const t = part / parts
      const r = lerp(a.r, b.r, t)
      add({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y, b.y, t) + r, reach: r })
    }
  }
  for (const { x, y, z, scale } of boulders) add({ x, z, y: y + scale * BOULDER_SIZE, reach: scale * BOULDER_SIZE })
  return cells
}

/** The highest of everything below a place: ground, banks, and what lies on them. What lies before and behind is seen from the places there. */
const floorAt = (tops: Tops, x: number, z: number): number => {
  let floor = Math.max(terrainHeight(x, z), terrainHeight(x, z + BELOW), terrainHeight(x, z - BELOW), bedHeight(x) + bankHeight(x))
  const reach = Math.ceil(BELOW + WIDEST)
  for (let cell = Math.floor(x) - reach; cell <= Math.floor(x) + reach; cell++) {
    for (const top of tops.get(cell) ?? []) {
      if (top.y > floor && Math.hypot(top.x - x, top.z - z) < BELOW + top.reach) floor = top.y
    }
  }
  return floor
}

/** What lies below every place of a way. Asking the ground is the slow part: where the way has not moved, the answer of before is kept. */
export const floors = (xs: Float64Array, z: Float64Array, tops: Tops, before?: { readonly z: Float64Array; readonly floor: Float64Array }): Float64Array =>
  xs.map((x, n) => (before && before.z[n] === z[n] ? before.floor[n]! : floorAt(tops, x, z[n]!)))

/** The height of the camera: `lift` above a floor without steps. `grain`: metres between two places of the way. */
export const heights = (floor: Float64Array, lift: Float64Array, grain: number): Float64Array => {
  const level = FLOOR.even.reduce((values, metres) => evened(values, Math.round(metres / grain)), raised(floor, Math.round(FLOOR.reach / grain)))
  return level.map((y, n) => y + lift[n]!)
}
