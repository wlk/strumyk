import { clamp, lerp } from '../../core/math'
import { between, createRandom, type Random } from '../../core/random'
import type { WaterField } from '../../physics/buoyancy'
import type { Ground } from '../../world/ground'
import { DEEPEST } from '../../world/litter'
import { ravineWeight } from '../../world/stream'
import { DUG } from './looseDepth'

/** How many leaves lie on a square metre where they are 10 cm deep, how far around the player, metres, and how large they are. */
export interface LeafPlan { readonly perMetre: number; readonly reach: number; readonly size: number }

/** Where leaves lie: on this ground, beside this water, and this deep. */
export interface LitterPlace {
  readonly ground: Pick<Ground, 'nearHeight' | 'changeAt' | 'onChange' | 'minX' | 'minZ' | 'cell'>
  readonly water: WaterField
  readonly depthAt: (x: number, z: number) => number
}

/** Leaves come and go in squares of this size, metres. */
export const TILE = 2
/** How high they lie is counted in smaller squares, this many along each side. */
const CELLS = 10
/** Places along each side at which the depth is asked for: it changes slowly and takes long to work out. */
export const NODES = 5
const SEED = 6151

/** What a leaf is doing. One that is gone was dug away or has sunk in the stream. */
export const LEAF = { gone: 0, loose: 1, flat: 2, moving: 3 } as const

/** Added to the light of a leaf that has left its place: it lies on top of others now, wherever it lay before. */
export const MOVED = 1

/** The lowest leaf lies on the ground, and none lies exactly on another, metres. */
const LEAST = { lift: 0.003, more: 0.006 } as const
/** Most leaves of a pile are near its top: lower ones could not be seen. */
const TOWARD_TOP = 0.65
/** Leaves in a deep pile stand at all angles, thin ones lie flat: radians, and more for each metre of depth. */
const TIP = { least: 0.24, perMetre: 4.2, below: 0.5 } as const
/** Share of the light that the lowest leaves lose for each metre above them, and the most. */
const SHADE = { perMetre: 9, most: 0.72 } as const
const SIZE = [0.065, 0.115] as const
const CURL = [-0.35, 0.75] as const
/** The slope below a leaf is measured across this much ground, metres. */
const SLOPE = 0.07

/** Mostly brown beech leaves, some orange, a few grey undersides and oak. */
const KINDS = [0.3, 0.52, 0.62, 0.76, 0.8, 0.85, 0.9] as const
export const kindOf = (roll: number): number => KINDS.filter((until) => roll >= until).length

/** More leaves than this never lie on one tile. */
export const mostLeaves = ({ perMetre }: LeafPlan): number => Math.ceil(perMetre * (DEEPEST / 0.1) * TILE * TILE)

/**
 * The leaves of one square of the ground. The buffers are changed in place, and the graphics card reads the same
 * ones. Leaves are in the order in which they lie above each other: the first n are the lowest.
 */
export class LeafTile {
  /** Which square: it begins at `i`, `k` times its size. */
  i = 0
  k = 0
  count = 0
  /** Four numbers for each leaf: its middle, and how much light reaches it, 0..1, plus `MOVED` once it has left its place. */
  readonly spots: Float32Array
  /** Its rotation. */
  readonly turns: Float32Array
  /** Kind, curl, tone, and a random number for the small differences. */
  readonly looks: Float32Array
  readonly sizes: Float32Array
  /** How far up in its pile it lay, 0..1. With fewer leaves the highest are missing. */
  readonly ranks: Float32Array
  /** Height above the ground, metres. */
  readonly lifts: Float32Array
  readonly states: Uint8Array
  /** Where each moving leaf is in the list of those. */
  readonly flights: Int32Array
  /** Loose leaves in each cell, also those of other squares. `LeafLitter` counts them. */
  readonly piles = new Uint16Array(CELLS * CELLS)
  /** How deep they lay at first, metres, at places from corner to corner. */
  readonly depths = new Float32Array(NODES * NODES)
  /** Lowest and highest ground, metres. */
  low = 0
  high = 0
  /** Leaves lie up to this far outside of the square, because somebody kicked them there. */
  spread = 0
  /** Somebody walked through it, or something flew into it: it has to be kept as it is. */
  touched = false
  /** They grow with every change: when it was filled, and when leaves moved. */
  filled = 0
  moved = 0

  constructor(most: number) {
    this.spots = new Float32Array(most * 4)
    this.turns = new Float32Array(most * 4)
    this.looks = new Float32Array(most * 4)
    this.sizes = new Float32Array(most)
    this.ranks = new Float32Array(most)
    this.lifts = new Float32Array(most)
    this.states = new Uint8Array(most)
    this.flights = new Int32Array(most).fill(-1)
  }

  /** How many leaves there are if only this share of them has not rotted yet. */
  present(share: number): number {
    if (share >= 1) return this.count
    let [low, high] = [0, this.count]
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.ranks[middle]! < share) low = middle + 1
      else high = middle
    }
    return low
  }

  /** How far a place is outside of the square, metres. */
  outside(x: number, z: number): number {
    return Math.max(this.i * TILE - x, x - (this.i + 1) * TILE, this.k * TILE - z, z - (this.k + 1) * TILE, 0)
  }

  /** Looks again how far out its leaves are: those that floated furthest have sunk in the stream. */
  tighten(): void {
    const { spots, states, count, spread } = this
    this.spread = 0
    for (let n = 0; n < count; n++) if (states[n] !== LEAF.gone) this.spread = Math.max(this.spread, this.outside(spots[n * 4]!, spots[n * 4 + 2]!))
    if (this.spread !== spread) this.moved++
  }

  /** The cell at a place, which has to be in the square. */
  cellAt(x: number, z: number): number {
    const a = clamp(Math.floor(((x - this.i * TILE) / TILE) * CELLS), 0, CELLS - 1)
    const b = clamp(Math.floor(((z - this.k * TILE) / TILE) * CELLS), 0, CELLS - 1)
    return a * CELLS + b
  }
}

/** Height of a pile, metres, for each loose leaf in a cell. */
export const heightPerLeaf = ({ perMetre }: LeafPlan): number => (0.1 / perMetre) * (CELLS / TILE) ** 2

/**
 * Lays a leaf on a slope that rises by `riseX` and `riseZ` for each metre: turned by `yaw` and tipped to the front
 * and to the side. Writes into the buffer, because this is done for many thousands of leaves.
 */
export const layLeaf = (turns: Float32Array, at: number, riseX: number, riseZ: number, yaw: number, tipX: number, tipZ: number): void => {
  const [sy, cy, sx, cx, sz, cz] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(tipX / 2), Math.cos(tipX / 2), Math.sin(tipZ / 2), Math.cos(tipZ / 2)]
  const [px, py, pz, pw] = [cy * sx, sy * cx, -sy * sx, cy * cx]
  const [bx, by, bz, bw] = [px * cz + py * sz, py * cz - px * sz, pw * sz + pz * cz, pw * cz - pz * sz]
  // The shortest turn from straight up to the normal of the slope.
  const l = Math.hypot(riseX, 1, riseZ)
  const s = 1 / Math.hypot(riseZ / l, riseX / l, 1 + 1 / l)
  const [ax, az, aw] = [(-riseZ / l) * s, (riseX / l) * s, (1 + 1 / l) * s]
  turns[at] = aw * bx + ax * bw - az * by
  turns[at + 1] = aw * by - ax * bz + az * bx
  turns[at + 2] = aw * bz + ax * by + az * bw
  turns[at + 3] = aw * bw - ax * bx - az * bz
}

/** Where the tip of a leaf points, seen from above. */
export const yawOf = (turns: Float32Array, at: number): number => {
  const [x, y, z, w] = [turns[at]!, turns[at + 1]!, turns[at + 2]!, turns[at + 3]!]
  return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y))
}

const measure = ({ depthAt }: LitterPlace, i: number, k: number, depths: Float32Array): void => {
  const step = TILE / (NODES - 1)
  for (let n = 0; n < depths.length; n++) depths[n] = depthAt(i * TILE + Math.floor(n / NODES) * step, k * TILE + (n % NODES) * step)
}
/** The depth between the nodes; `u` and `v` are 0..1 across the tile. */
const depthBetween = (nodes: Float32Array, u: number, v: number): number => {
  const [fu, fv] = [u * (NODES - 1), v * (NODES - 1)]
  const [a, b] = [Math.min(NODES - 2, Math.floor(fu)), Math.min(NODES - 2, Math.floor(fv))]
  const c = a * NODES + b
  return lerp(lerp(nodes[c]!, nodes[c + 1]!, fv - b), lerp(nodes[c + NODES]!, nodes[c + NODES + 1]!, fv - b), fu - a)
}

const randomOf = (i: number, k: number): Random => createRandom(SEED + Math.imul(i, 73856093) + Math.imul(k, 19349663))

/** Scatters the leaves of one square, always the same ones. */
export const fillTile = (tile: LeafTile, i: number, k: number, place: LitterPlace, plan: LeafPlan): void => {
  const { ground, water } = place
  const { spots, looks, sizes, ranks, lifts, states, turns, depths } = tile
  const random = randomOf(i, k)
  const most = mostLeaves(plan)
  const tone = 1.2 - ravineWeight((i + 0.5) * TILE) * 0.5
  let [count, low, high] = [0, Infinity, -Infinity]
  Object.assign(tile, { i, k, spread: 0, touched: false })
  measure(place, i, k, depths)
  for (let n = 0; n < most; n++) {
    const [u, v] = [random(), random()]
    const depth = depthBetween(depths, u, v)
    if (random() * DEEPEST >= depth) continue
    const [x, z] = [(i + u) * TILE, (k + v) * TILE]
    if (water.surfaceAt(x, z) !== null || Math.abs(ground.changeAt(x, z)) > DUG) continue
    const floor = ground.nearHeight(x, z)
    const rank = n / most
    const lift = depth * rank ** TOWARD_TOP + LEAST.lift + LEAST.more * random()
    const tip = (TIP.least + TIP.perMetre * depth) * lerp(TIP.below, 1, rank)
    layLeaf(turns, count * 4, (ground.nearHeight(x + SLOPE, z) - floor) / SLOPE, (ground.nearHeight(x, z + SLOPE) - floor) / SLOPE,
      random() * Math.PI * 2, between(random, -tip, tip), between(random, -tip, tip))
    spots[count * 4] = x
    spots[count * 4 + 1] = floor + lift
    spots[count * 4 + 2] = z
    spots[count * 4 + 3] = 1 - Math.min(SHADE.most, depth * SHADE.perMetre) * (1 - rank)
    looks[count * 4] = kindOf(random())
    looks[count * 4 + 1] = between(random, ...CURL)
    looks[count * 4 + 2] = Math.min(1, random() * tone)
    looks[count * 4 + 3] = random()
    sizes[count] = between(random, ...SIZE) * plan.size
    ranks[count] = rank
    lifts[count] = lift
    states[count] = LEAF.loose
    low = Math.min(low, floor)
    high = Math.max(high, floor)
    count++
  }
  Object.assign(tile, { count, low: count > 0 ? low : 0, high: count > 0 ? high : 0 })
  tile.filled++
  tile.moved++
}
