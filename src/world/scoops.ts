import { smoothstep } from '../core/math'
import { noise2 } from '../core/noise'

/**
 * What one scoop of a shovel leaves: a floor and walls instead of a smooth bowl, with an edge that is ragged from cell to cell.
 * `floor`: up to this share of the radius it is as deep as in the middle. `edge` and `depth`: so much closer or further away the edge
 * is here and there, and so much more or less soil comes out, as shares.
 */
const BITE = { floor: 0.56, edge: 0.17, depth: 0.34 } as const
/**
 * Some of the soil falls off the blade and lies around the hole: this share of a scoop, up to so many radii from its middle. The
 * crumbs stay where nobody has dug, and never lie higher than this, metres: they are no wall that would keep water out of a trench.
 */
export const CRUMBS = { share: 0.05, from: 1, to: 1.6, highest: 0.02, dug: -0.004 } as const
/**
 * A heap is a cone with a round top. Some clods stick out of it, up to so much higher than the rest, as a share. Nothing is lower than
 * the rest: water finds every pit in a dam.
 */
const HEAP = { round: 1.4, lumps: 1.4 } as const
/** Cells that were dug this much deeper, or heaped up this much higher, get other numbers: otherwise every scoop would make the same high places higher. Metres. */
const LAYER = 0.045
/** Two kinds of unevenness of the same cell have nothing to do with each other. */
const KINDS = { edge: 0, depth: 977, crumbs: 1953, heap: 2931 } as const

/** A cell seen from the middle of a scoop: its numbers in the world, the distance as a share of the radius, and how much the ground there has changed before, metres. */
export interface CellAt { readonly i: number; readonly k: number; readonly far: number; readonly change: number }

/** -1..1, the same for everybody who digs at the same place in the same way. */
const rough = ({ i, k, change }: CellAt, kind: number): number => noise2(i + kind, k + Math.floor(change / LAYER) * 61)

/** How much of a whole scoop comes out of a cell. */
export const bitten = (cell: CellAt): number => {
  const far = cell.far * (1 + BITE.edge * rough(cell, KINDS.edge))
  return (1 - smoothstep(BITE.floor, 1, far)) * (1 + BITE.depth * rough(cell, KINDS.depth))
}

/** Which part of the crumbs falls there: a lot in a few cells, and nothing in many. */
export const crumbled = (cell: CellAt): number => {
  if (cell.far < CRUMBS.from || cell.far > CRUMBS.to || cell.change < CRUMBS.dug || cell.change > CRUMBS.highest) return 0
  const some = Math.max(0, rough(cell, KINDS.crumbs))
  return some ** 1.5 * (1 - smoothstep(CRUMBS.from, CRUMBS.to, cell.far))
}

/** Which part of the soil that somebody throws there comes to lie in a cell. */
export const piled = (cell: CellAt): number => Math.max(0, 1 - cell.far * cell.far) ** HEAP.round * (1 + HEAP.lumps * Math.max(0, rough(cell, KINDS.heap)) ** 3)
