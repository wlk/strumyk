import type { AnyRow } from '../core/rolling'

/** Time for new pieces of the surroundings in one picture, milliseconds. */
const MAKING = 2.5
/** After a jump over more than this many metres everything is made at once. */
const JUMP = 24

/** Makes the surroundings piece by piece while the player walks, the rows that come first in the list before the others. */
export class Making {
  private madeFor = { x: Infinity, z: 0 }

  constructor(private readonly rows: readonly AnyRow[], private readonly now: () => number = () => performance.now()) {}

  /** One piece of each row, the closest: there is something of every kind then. */
  begin(x: number, z: number): void {
    for (const row of this.rows) {
      row.follow(x, z)
      row.work(() => row.pieces.size > 0)
    }
  }

  /** The next picture counts as one from a place where nobody has been before. */
  forget(): void { this.madeFor = { x: Infinity, z: 0 } }

  /** Make what comes into reach and give up what is left behind. Returns whether the player just arrived from far away. */
  follow(x: number, z: number): boolean {
    const all = Math.hypot(x - this.madeFor.x, z - this.madeFor.z) > JUMP
    this.madeFor = { x, z }
    for (const row of this.rows) row.follow(x, z)
    const until = this.now() + MAKING
    const isTimeUp = () => !all && this.now() > until
    for (const row of this.rows) {
      row.work(isTimeUp)
      if (isTimeUp()) break
    }
    return all
  }
}
