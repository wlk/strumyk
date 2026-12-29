import { LEAF_KINDS } from '../config/leafAtlas'
import { total } from '../core/math'

/**
 * How often each leaf of the atlas lies around, cell by cell. Mostly beech in brown, gold and orange (0, 1, 2, 4, 5, 13),
 * some oak, and one aspen (12).
 */
const SHARES = [
  0.2, 0.16, 0.08, 0.05,
  0.08, 0.08, 0.03, 0.03,
  0.03, 0.03, 0.03, 0.03,
  0.03, 0.08, 0.03, 0.03,
] as const
/** The roll below which each kind comes. */
const UNTIL = SHARES.map((_, kind) => total(SHARES.slice(0, kind + 1)))

/** The kind of a leaf, as a cell of the atlas, for a random number from 0 to 1. */
export const kindOf = (roll: number): number => {
  const kind = UNTIL.findIndex((until) => roll < until)
  return kind < 0 ? LEAF_KINDS - 1 : kind
}
