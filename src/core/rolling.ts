/** A row of equal pieces along the stream, of which only those around the player are made. */
export interface Row<T> {
  /** Where the first piece starts, the length of each, metres, and how many there are. */
  readonly from: number
  readonly size: number
  readonly count: number
  /** Pieces closer than `reach` are made, those further away than `keep` are given up again. */
  readonly reach: number
  readonly keep: number
  /** Makes a piece little by little: at every `yield` the work may be interrupted. */
  readonly make: (n: number) => Generator<void, T>
  readonly drop?: (piece: T) => void
}

/** What the owner of several rows needs to keep them going. */
export type AnyRow = Pick<Rolling<unknown>, 'follow' | 'work' | 'isComplete'>

interface Job<T> { readonly n: number; readonly work: Generator<void, T> }

/** Makes and drops the pieces of a row while the player walks along it, without long breaks between two pictures. */
export class Rolling<T> {
  /** Changed in place: whoever draws or uses the pieces reads this every step. */
  readonly pieces = new Map<number, T>()
  private job: Job<T> | null = null
  private x = Number.NaN

  constructor(private readonly row: Row<T>) {}

  /** Metres between the player and a piece. */
  distance(n: number): number {
    const start = this.row.from + n * this.row.size
    return Math.max(0, start - this.x, this.x - start - this.row.size)
  }

  follow(x: number): void {
    this.x = x
    if (this.row.keep === Infinity) return
    for (const [n, piece] of this.pieces) {
      if (this.distance(n) <= this.row.keep) continue
      this.pieces.delete(n)
      this.row.drop?.(piece)
    }
    if (this.job && this.distance(this.job.n) > this.row.reach) this.job = null
  }

  get isComplete(): boolean { return this.job === null && this.nearestMissing() === null }

  /** Go on until everything within reach is there, or until `isTimeUp`, which is asked after every portion. */
  work(isTimeUp: () => boolean): void {
    for (;;) {
      this.job ??= this.nextJob()
      if (!this.job) return
      const { n, work } = this.job
      const step = work.next()
      if (step.done) {
        this.pieces.set(n, step.value)
        this.job = null
      }
      if (isTimeUp()) return
    }
  }

  clear(): void {
    for (const piece of this.pieces.values()) this.row.drop?.(piece)
    this.pieces.clear()
    this.job = null
  }

  private nextJob(): Job<T> | null {
    const n = this.nearestMissing()
    return n === null ? null : { n, work: this.row.make(n) }
  }

  private nearestMissing(): number | null {
    const { from, size, count, reach } = this.row
    const middle = Math.floor((this.x - from) / size)
    for (let step = 0; step <= Math.ceil(reach / size) + 1; step++) {
      for (const n of step === 0 ? [middle] : [middle + step, middle - step]) {
        if (n >= 0 && n < count && !this.pieces.has(n) && this.distance(n) < reach) return n
      }
    }
    return null
  }
}
