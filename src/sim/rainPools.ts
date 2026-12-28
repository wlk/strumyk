import type { Area } from '../world/ground'
import { HollowFinder, levelOf, type Hollow } from './hollows'
import type { WaterSim } from './waterSim'

/** Hollows are looked for in stretches of so many columns, which belong to them for good. */
const STRETCH = 40
/** So many columns more on both sides have to be open: a hollow may go on there. */
const AROUND = 160
/** Hollows closer than `reach` are looked after. Beyond `sight` nobody sees how their water got there: it is there at once. Metres. */
const NEAR = { reach: 60, sight: 45 } as const
/** Whoever is suddenly this far away has not walked there, metres. */
const JUMP = 12
/** How fast the water of a hollow rises in the heaviest rain, and how fast the ground takes it, m/s. */
const RATE = { rise: 0.003, sink: 0.0012 } as const
/** Seconds between two looks at the water. */
const EVERY = 0.25
/** Seconds until a stretch is searched again. A dam that washes away changes the ground several times a second, for minutes. */
const REST = 1.5
/** Smaller changes of the level are collected first, metres. */
const NOTABLE = 3e-4
/** Less water than this in the deepest place, metres, is only wet ground: leaves and soil take it. */
const LEAST = 0.012

export interface PoolPlaces {
  /** Where the bed of the stream is: water runs away there. */
  readonly isOutlet: (i: number, k: number) => boolean
  /**
   * Which share of the rain on a hollow stays in it, 0..1. In all others the ground takes it at once, and what the stream or a splash left
   * there after a while.
   */
  readonly catches: (hollow: Hollow) => number
  /** Whether somebody dug it. In frost nothing runs into such a hole any more, while the puddles of the autumn lie there as ice. */
  readonly isDug: (hollow: Hollow) => boolean
}

interface Pool {
  readonly hollow: Hollow
  readonly catches: number
  readonly isDug: boolean
  /** Whether there was any water in it at the last look. */
  readonly isWet: boolean
  /** The level that its water has reached, or null while it is on its way. */
  readonly settledAt: number | null
}

/**
 * Rain that stands in the hollows of the ground: in natural ones and in holes that somebody dug. All of it follows from one
 * number, how much rain has gathered on the ground, so nobody has to remember it pool by pool. The water is ordinary water of
 * the solver that rests: people, things and ice find it there, and it moves as soon as something touches it.
 */
export class RainPools {
  private readonly finder: HollowFinder
  private readonly stretches = new Map<number, readonly Pool[]>()
  /** Stretches where the ground has changed since they were searched. What was found before counts until they are searched again. */
  private readonly stale = new Set<number>()
  /** When each stretch was searched last, on the clock of `seconds`. */
  private readonly searchedAt = new Map<number, number>()
  private seconds = 0
  private job: { readonly n: number; readonly work: Generator<void, readonly Hollow[]> } | null = null
  private x = Number.NaN
  private waited = 0

  constructor(private readonly water: WaterSim, private readonly places: PoolPlaces) {
    const { nx, nz, cell, bed } = water
    this.finder = new HollowFinder({ nx, nz, cell, bed, isOutlet: places.isOutlet })
  }

  /** One step. `gathered`: metres of rain that stand on the ground. `frost`: at 1 all of it is hard, and no water moves in the ground. */
  update(dt: number, x: number, gathered: number, frost = 0): void {
    const arrives = !(Math.abs(x - this.x) < JUMP)
    this.x = x
    this.seconds += dt
    if (arrives) {
      while (this.search(0));
      this.level(Infinity, gathered, frost)
      this.settle()
      return
    }
    this.search(REST)
    this.waited += dt
    if (this.waited < EVERY) return
    this.level(this.waited, gathered, frost)
    this.settle()
    this.waited = 0
  }

  /** With the next step all water is where it belongs, without having risen or seeped away: for whoever has just arrived. */
  atOnce(): void { this.x = Number.NaN }

  /** Somebody dug or heaped up soil: the water there moves, and the hollows are others now. The bed of the water has changed already. */
  reshape(area: Area): void {
    this.judge(area, ({ cells }) => this.water.wake(cells))
    // Where the ground held no water before, it may now: also in the stretch beside.
    for (let n = Math.floor(area.i0 / STRETCH) - 1; n <= Math.floor(area.i1 / STRETCH) + 1; n++) this.searchAgain(n)
  }

  /** How much rain gets into the hollows below this area has to be asked again: somebody has built something there. */
  judge({ i0, i1, k0, k1 }: Area, each: (hollow: Hollow) => void = () => {}): void {
    for (const [n, pools] of this.stretches) for (const { hollow } of pools) {
      const { box } = hollow
      if (box.i0 > i1 + 1 || box.i1 < i0 - 1 || box.k0 > k1 + 1 || box.k1 < k0 - 1) continue
      each(hollow)
      // A long trench belongs to the stretch where it is deepest, and that may be far from where somebody cut it open.
      this.searchAgain(n)
    }
  }

  /** A search that is going on is finished all the same, or a stretch where the ground never rests would never be searched. It finds too little rather than too much. */
  private searchAgain(n: number): void { if (this.stretches.has(n) || this.job?.n === n) this.stale.add(n) }

  /** The rows of columns first..last-1 between which water stands in a hollow. */
  eachSpan(first: number, last: number, visit: (i: number, from: number, to: number) => void): void {
    for (let n = Math.floor(first / STRETCH) - 1; n <= Math.floor(last / STRETCH) + 1; n++) {
      for (const { hollow: { box, spans }, isWet } of this.stretches.get(n) ?? []) {
        if (!isWet) continue
        for (let i = Math.max(first, box.i0); i <= Math.min(last - 1, box.i1); i++) visit(i, spans[(i - box.i0) * 2]!, spans[(i - box.i0) * 2 + 1]!)
      }
    }
  }

  private isWet({ cells }: Hollow): boolean {
    const { depth } = this.water
    for (const c of cells) if (depth[c]! > 0) return true
    return false
  }

  /** One portion of the search for hollows. Returns whether there is more to do. `rest`: seconds that a stretch is left alone after its last search. */
  private search(rest: number): boolean {
    if (!this.job) {
      const n = this.nextStretch(rest)
      if (n === null) return false
      this.stale.delete(n)
      this.job = { n, work: this.finder.find(n * STRETCH, Math.min(this.water.nx, (n + 1) * STRETCH)) }
    }
    const { n, work } = this.job
    const { done, value } = work.next()
    if (!done) return true
    this.stretches.set(n, value.map((hollow) => ({ hollow, catches: this.places.catches(hollow), isDug: this.places.isDug(hollow), isWet: this.isWet(hollow), settledAt: null })))
    this.searchedAt.set(n, this.seconds)
    this.job = null
    return true
  }

  /** The nearest stretch that has to be searched, or null. */
  private nextStretch(rest: number): number | null {
    const middle = Math.floor(this.water.columnAt(this.x) / STRETCH)
    const most = Math.ceil(NEAR.reach / (STRETCH * this.water.cell))
    for (let away = 0; away <= most; away++) for (const n of away === 0 ? [middle] : [middle + away, middle - away]) {
      if ((!this.stretches.has(n) || (this.stale.has(n) && this.seconds - this.searchedAt.get(n)! >= rest)) && this.isOpen(n)) return n
    }
    return null
  }

  private isOpen(n: number): boolean {
    const { nx } = this.water
    if (n < 0 || n * STRETCH >= nx) return false
    for (let i = Math.max(0, n * STRETCH - AROUND); i < Math.min(nx, (n + 1) * STRETCH + AROUND); i++) if (!this.water.isOpen(i)) return false
    return true
  }

  /** Metres along the stream from the player to the middle of a stretch. */
  private distance(n: number): number {
    const { minX, cell } = this.water
    return Math.abs(minX + (n + 0.5) * STRETCH * cell - this.x)
  }

  /** The water in every hollow comes closer to where the rain would have it. */
  private level(seconds: number, gathered: number, frost: number): void {
    for (const [n, pools] of this.stretches) {
      const distance = this.distance(n)
      if (distance > NEAR.reach) continue
      const time = distance > NEAR.sight || seconds === Infinity ? Infinity : seconds * (1 - frost)
      const next = pools.map((pool) => this.levelled(pool, time, pool.isDug && frost === 1 ? 0 : gathered))
      if (next.some((pool, m) => pool !== pools[m])) this.stretches.set(n, next)
    }
  }

  private levelled(pool: Pool, seconds: number, gathered: number): Pool {
    const { water } = this
    const { hollow, catches, settledAt } = pool
    const goal = catches > 0 ? this.goalOf(hollow, gathered * catches) : -Infinity
    // Nearly all hollows are dry nearly all of the time.
    if (goal === -Infinity && !this.isWet(hollow)) return pool.isWet ? { ...pool, isWet: false, settledAt: null } : pool
    if (settledAt !== null && Math.abs(goal - settledAt) < NOTABLE && !this.isAwake(hollow)) return pool
    const changed = water.levelOut(hollow.cells, goal, hollow.brim, RATE.rise * seconds, RATE.sink * seconds)
    return { ...pool, isWet: this.isWet(hollow), settledAt: changed && seconds !== Infinity ? null : goal }
  }

  /** How high the rain that has gathered would stand in a hollow. */
  private goalOf(hollow: Hollow, gathered: number): number {
    const level = levelOf(hollow, this.water, gathered * hollow.area)
    return level - this.water.bed[hollow.cells[0]!]! < LEAST ? -Infinity : level
  }

  private isAwake({ box, spans }: Hollow): boolean {
    for (let i = box.i0, n = 0; i <= box.i1; i++, n += 2) if (this.water.isAwake(i, spans[n]!, spans[n + 1]!)) return true
    return false
  }

  /** Water that has come to rest is worked out no more. */
  private settle(): void {
    const calm: Int32Array[] = []
    for (const [n, pools] of this.stretches) {
      if (this.distance(n) > NEAR.reach) continue
      for (const { hollow, isWet } of pools) if (isWet && this.isAwake(hollow) && this.water.isCalm(hollow.cells, hollow.brim)) calm.push(hollow.cells)
    }
    if (calm.length > 0) this.water.rest(calm)
  }
}
