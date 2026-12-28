import { between, type Random } from '../../core/random'
import type { WaterSim } from '../waterSim'

/** The ground as a frog finds it. */
export interface Land {
  heightAt(x: number, z: number): number
  /** Whether nothing stands or lies there: trunks, rocks, wood. `room` in metres. */
  isFree(x: number, z: number, room: number): boolean
}

/** A place on dry ground beside the water. `toX`, `toZ`: the level way from there to the water, one metre long. */
export interface Seat { readonly x: number; readonly z: number; readonly toX: number; readonly toZ: number }

/** Shallower water is no water for a frog, metres. */
const WET = 0.01
/** Faster water carries them and their spawn away, m/s. */
const STILL = 0.06
/**
 * Where a frog sits, in metres: so far back from the edge, so high above the water, on ground that rises no more than
 * `steep` metres per metre, with so much `room` around it.
 */
const SEAT = { back: [0.02, 0.2], above: [-0.005, 0.1], steep: 0.6, room: 0.05 } as const
/** At one of these distances from the edge the water has to be so deep that it can jump in, metres. */
const DIVE = { places: [0.35, 0.6, 0.9], depth: 0.05 } as const
/** Cells around the edge that tell which way the water is. */
const AROUND = 3
/** The ground is looked at so far from the middle of a frog, metres. */
const HALF = 0.05

/** Still water and its edge, as frogs know them. It works on the grid of the water, so it knows of dams, trenches and puddles. */
export class Shore {
  private readonly flow = [0, 0]

  constructor(private readonly water: WaterSim, private readonly land: Land) {}

  heightAt(x: number, z: number): number { return this.land.heightAt(x, z) }
  isFree(x: number, z: number): boolean { return this.land.isFree(x, z, SEAT.room) }
  depthAt(x: number, z: number): number { return this.water.depthAt(x, z) }
  /** The surface of the water, or the ground where there is none. */
  levelAt(x: number, z: number): number { return this.water.surfaceAt(x, z) ?? this.land.heightAt(x, z) }

  isStill(x: number, z: number): boolean {
    const cell = this.water.indexAt(x, z)
    if (cell < 0) return false
    this.water.cellVelocity(cell, this.flow)
    return Math.hypot(this.flow[0]!, this.flow[1]!) < STILL
  }

  /** The first edge between water and land from there across the stream: a place to sit beside it, or null if it suits no frog. */
  seatFrom(x: number, z: number, way: 1 | -1, random: Random): Seat | null {
    const { depth, nz, lo, hi } = this.water
    const i = this.water.columnAt(x)
    if (i < AROUND || i >= this.water.nx - AROUND) return null
    const [first, last] = [Math.max(AROUND, lo[i]! - 1), Math.min(nz - 1 - AROUND, hi[i]! + 1)]
    const isWet = (row: number): boolean => depth[i * nz + row]! > WET
    let row = Math.min(last, Math.max(first, this.water.rowAt(z)))
    const began = isWet(row)
    while (row >= first && row <= last && isWet(row) === began) row += way
    return row < first || row > last ? null : this.seatAt(i, began ? row - way : row, began ? row : row - way, random)
  }

  /** `wet` and `dry` are two neighbouring rows of column i. */
  private seatAt(i: number, wet: number, dry: number, random: Random): Seat | null {
    const { minX, minZ, cell } = this.water
    const [edgeX, edgeZ] = [minX + (i + 0.5) * cell, minZ + Math.max(wet, dry) * cell]
    const [alongX, alongZ] = this.towardWater(i, dry)
    const long = Math.hypot(alongX, alongZ)
    if (long === 0) return null
    const [toX, toZ] = [alongX / long, alongZ / long]
    const back = between(random, ...SEAT.back)
    const seat = { x: edgeX - toX * back, z: edgeZ - toZ * back, toX, toZ }
    const level = this.levelAt(edgeX, minZ + (wet + 0.5) * cell)
    return this.isGoodSeat(seat, level) && this.isGoodPool(edgeX, edgeZ, toX, toZ) ? seat : null
  }

  /** From a cell at the edge to the middle of the water around it, in cells. */
  private towardWater(i: number, row: number): readonly [number, number] {
    const { depth, nz } = this.water
    let [x, z] = [0, 0]
    for (let di = -AROUND; di <= AROUND; di++) for (let dk = -AROUND; dk <= AROUND; dk++) {
      if (depth[(i + di) * nz + row + dk]! <= WET) continue
      x += di
      z += dk
    }
    return [x, z]
  }

  private isGoodSeat({ x, z, toX, toZ }: Seat, level: number): boolean {
    if (this.depthAt(x, z) > WET) return false
    const { land } = this
    const above = land.heightAt(x, z) - level
    if (above < SEAT.above[0] || above > SEAT.above[1]) return false
    const [ahead, behind] = [land.heightAt(x + toX * HALF, z + toZ * HALF), land.heightAt(x - toX * HALF, z - toZ * HALF)]
    const [right, left] = [land.heightAt(x - toZ * HALF, z + toX * HALF), land.heightAt(x + toZ * HALF, z - toX * HALF)]
    return Math.hypot(ahead - behind, right - left) < SEAT.steep * 2 * HALF && this.isFree(x, z)
  }

  private isGoodPool(x: number, z: number, toX: number, toZ: number): boolean {
    let deepest = 0
    for (const metres of DIVE.places) {
      const [px, pz] = [x + toX * metres, z + toZ * metres]
      if (!this.isStill(px, pz)) return false
      deepest = Math.max(deepest, this.depthAt(px, pz))
    }
    return deepest >= DIVE.depth
  }
}
