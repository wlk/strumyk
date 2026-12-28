import type { AnyRow } from '../core/rolling'

/** Time for new pieces of the surroundings in one picture, milliseconds. */
const MAKING = 2.5
/** After a jump over more than this many metres everything is made at once. */
const JUMP = 24

/** Makes the surroundings piece by piece while the player walks, the rows that come first in the list before the others. */
export class Making {
  private madeFor = Infinity

  constructor(private readonly rows: readonly AnyRow[], private readonly now: () => number = () => performance.now()) {}

  /** Make what comes into reach and give up what is left behind. Returns whether the player just arrived from far away. */
  follow(x: number): boolean {
    const all = Math.abs(x - this.madeFor) > JUMP
    this.madeFor = x
    for (const row of this.rows) row.follow(x)
    const until = this.now() + MAKING
    const isTimeUp = () => !all && this.now() > until
    for (const row of this.rows) {
      row.work(isTimeUp)
      if (isTimeUp()) break
    }
    return all
  }
}
