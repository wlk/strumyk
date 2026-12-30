import type { FrogLife } from '../../config/frogs'
import { levelDistance } from '../../core/math'
import { createRandom, between, type Random } from '../../core/random'
import type { WaterSim } from '../waterSim'

/** Eggs in clear jelly, as big as two fists. */
export interface Clump {
  readonly x: number
  readonly z: number
  /** Metres. */
  readonly radius: number
  readonly seed: number
}

/** Spawn lies in the same places for everybody: every stretch of the stream has a sequence of its own, which begins here. */
const SPAWN_SEED = 90_210
/** The stream is looked through in stretches this long, metres, so many of them to both sides of somebody. */
const STRETCH = 3
const AROUND = 8
/** Share of the stretches in which frogs have spawned, as long as there is a good place, and how often one is looked for. */
const CHANCE = 0.5
const TRIES = 5
/** Water of this depth warms up in the sun and does not dry up at once, metres. The first number is what it takes at least. */
const DEPTH = { least: 0.065, wanted: [0.08, 0.17], most: 0.32 } as const
/** Water that is let into its bed takes some seconds until it flows. A place is looked for again as often as this, and only then it counts for good. */
const SETTLES = 40
/** Such a place is at most this far from the edge of the water, metres. */
const SHORE = 1.6
/** Faster water would carry it away, m/s. Behind a stone in the brook it is slow as well: so many cells further on it has to be, too. */
const STILL = 0.04
const NEARBY = [[4, 0], [-4, 0], [0, 4], [0, -4], [8, 0], [-8, 0], [0, 8], [0, -8]] as const
/** They lay their clumps beside each other: how many, how far from the first one, and how big, metres. */
const CLUMPS = { most: 4, apart: [0.1, 0.42], radius: [0.05, 0.095], overlap: 0.8 } as const
const WET = 0.01

const NONE: readonly Clump[] = []
/** The numbers of a stretch are always the same, so only other water can bring other places. */
const isSame = (a: readonly Clump[], b: readonly Clump[]): boolean => a.length === b.length && a.every(({ x, z }, n) => x === b[n]!.x && z === b[n]!.z)

/** Clumps of spawn in shallow still water. They are looked for as somebody comes along, because water is where the player lets it be. */
export class Spawn {
  private readonly stretches = new Map<number, { readonly clumps: readonly Clump[]; readonly looks: number }>()
  private found = NONE
  private isTime = false
  private readonly flow = [0, 0]

  constructor(private readonly water: WaterSim) {}

  /** The same list as long as nothing new is found. */
  get clumps(): readonly Clump[] { return this.isTime ? this.found : NONE }

  configure(life: FrogLife | null): void { this.isTime = life?.spawn ?? false }

  /** Looks through the water around somebody. Call it a few times a second. */
  lookAround(x: number): void {
    if (!this.isTime) return
    const middle = Math.floor(x / STRETCH)
    let isNew = false
    for (let n = middle - AROUND; n <= middle + AROUND; n++) {
      const { clumps: before, looks } = this.stretches.get(n) ?? { clumps: NONE, looks: 0 }
      if (looks >= SETTLES || !this.isOpen(n)) continue
      const clumps = this.search(n)
      this.stretches.set(n, { clumps, looks: looks + 1 })
      isNew ||= !isSame(clumps, before)
    }
    if (isNew) this.found = [...this.stretches.values()].flatMap(({ clumps }) => clumps)
  }

  private isOpen(n: number): boolean {
    const [first, last] = [this.water.columnAt(n * STRETCH), this.water.columnAt((n + 1) * STRETCH)]
    return first >= 0 && last < this.water.nx && this.water.isOpen(first) && this.water.isOpen(last)
  }

  private search(n: number): readonly Clump[] {
    const random = createRandom(SPAWN_SEED + n)
    if (random() > CHANCE) return NONE
    for (let k = 0; k < TRIES; k++) {
      const place = this.placeIn((n + random()) * STRETCH, random)
      if (place) return this.layAround(place, random)
    }
    return NONE
  }

  /** In a line across the stream: from one of its edges on to where the water is as deep as they like it. */
  private placeIn(x: number, random: Random): { readonly x: number; readonly z: number } | null {
    const { minZ, cell, nz, depth } = this.water
    const column = this.water.columnAt(x) * nz
    const wanted = between(random, ...DEPTH.wanted)
    const places: number[] = []
    for (let row = 1; row < nz; row++) {
      const [before, here] = [depth[column + row - 1]! > WET, depth[column + row]! > WET]
      if (before === here) continue
      const place = this.wade(column, here ? row : row - 1, here ? 1 : -1, wanted)
      if (place !== null) places.push(place)
    }
    if (places.length === 0) return null
    return { x, z: minZ + (places[Math.floor(random() * places.length)]! + 0.5) * cell }
  }

  /** From the edge into the water: the first row that is as deep as wanted, or the deepest one. */
  private wade(column: number, from: number, way: 1 | -1, wanted: number): number | null {
    const { depth, nz, cell } = this.water
    let deepest = from
    for (let row = from; row >= 0 && row < nz && Math.abs(row - from) * cell < SHORE; row += way) {
      const here = depth[column + row]!
      if (here <= WET) break
      if (here > depth[column + deepest]!) deepest = row
      if (here >= wanted) break
    }
    return this.suits(column + deepest) ? deepest : null
  }

  private suits(cell: number): boolean {
    const { depth, nz } = this.water
    if (depth[cell]! < DEPTH.least || depth[cell]! > DEPTH.most) return false
    return this.isStill(cell) && NEARBY.every(([i, k]) => this.isStill(cell + i * nz + k))
  }

  private isStill(cell: number): boolean {
    this.water.cellVelocity(cell, this.flow)
    return Math.hypot(this.flow[0]!, this.flow[1]!) < STILL
  }

  private layAround({ x, z }: { readonly x: number; readonly z: number }, random: Random): readonly Clump[] {
    const clumps: Clump[] = [{ x, z, radius: between(random, ...CLUMPS.radius), seed: random() }]
    for (let n = Math.floor(random() * CLUMPS.most); n > 0; n--) {
      const [angle, apart] = [random() * 2 * Math.PI, between(random, ...CLUMPS.apart)]
      const clump = { x: x + Math.cos(angle) * apart, z: z + Math.sin(angle) * apart, radius: between(random, ...CLUMPS.radius), seed: random() }
      const cell = this.water.indexAt(clump.x, clump.z)
      const hasRoom = clumps.every((other) => levelDistance(other, clump) > (other.radius + clump.radius) * CLUMPS.overlap)
      if (cell >= 0 && hasRoom && this.suits(cell)) clumps.push(clump)
    }
    return clumps
  }
}
