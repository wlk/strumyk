import * as THREE from 'three'
import type { WaterSim } from '../sim/waterSim'
import { Edges } from './edges'
import type { Bands } from './waterBands'

/** So many columns of the map are in the picture together or not at all: two metres of the stream. */
const BLOCK = 20
/** Somebody who moves and turns less than this within a thirtieth of a second needs nothing written in between. Metres, radians. */
const ROOM = { moved: 0.4, turned: 0.1 } as const
/** Waves, banks, and the ground that shines through the water or lies wet beside it are so close to the water, metres. */
const AROUND = { height: 1, beside: 0.4 } as const
/** The box around a block lies along the axes of the world. */
const STRAIGHT = new THREE.Matrix4()

/** Which columns of the map of the water the picture may show: most of its 96 m lie behind the eyes or beside them. */
export class SeenWater {
  private readonly edges = new Edges(ROOM)
  private readonly seen: Uint8Array
  private readonly middle = new THREE.Vector3()
  private readonly half = new THREE.Vector3()
  /** Around the water of a block: rows, and heights in metres. */
  private readonly rows = new THREE.Vector2()
  private readonly heights = new THREE.Vector2()

  constructor(private readonly sim: WaterSim, private readonly columns: number) { this.seen = new Uint8Array(columns) }

  /** Whether a column may be in the picture, or lies so few columns beside one that may. */
  has(n: number, beside = 0): boolean { return this.seen[n] === 1 || this.seen[n - beside] === 1 || this.seen[n + beside] === 1 }

  /** Whether the columns that were found last are still enough for these eyes. */
  isEnoughFor(eyes: THREE.PerspectiveCamera): boolean { return this.edges.holds(eyes) }

  /** `water`: where there is water now, and where the map still has some. `first`: column of the grid with which the map begins. */
  find(eyes: THREE.PerspectiveCamera, first: number, water: readonly Bands[]): void {
    this.edges.look(eyes)
    for (let from = 0; from < this.columns; from += BLOCK) {
      const to = Math.min(this.columns, from + BLOCK)
      this.seen.fill(this.mayShow(from, to, first, water) ? 1 : 0, from, to)
    }
  }

  all(): void { this.seen.fill(1) }

  private mayShow(from: number, to: number, first: number, water: readonly Bands[]): boolean {
    const { sim: { minX, minZ, cell }, rows, heights, middle, half } = this
    rows.set(Infinity, -Infinity)
    heights.set(Infinity, -Infinity)
    for (const bands of water) for (let n = from; n < to; n++) for (let m = 0; m < bands.count(n); m++) this.measure(n + first, bands.from(n, m), bands.to(n, m))
    if (rows.y < rows.x) return false
    middle.set(minX + (first + (from + to) / 2) * cell, (heights.x + heights.y) / 2, minZ + ((rows.x + rows.y + 1) / 2) * cell)
    half.set(((to - from) / 2) * cell, (heights.y - heights.x) / 2 + AROUND.height, ((rows.y - rows.x + 1) / 2) * cell + AROUND.beside)
    return this.edges.mayShowBox(STRAIGHT, middle, half)
  }

  private measure(i: number, from: number, to: number): void {
    const { rows, heights, sim: { nz, bed, depth } } = this
    const at = i * nz + ((from + to) >> 1)
    const level = bed[at]! + depth[at]!
    rows.set(Math.min(rows.x, from), Math.max(rows.y, to))
    heights.set(Math.min(heights.x, level), Math.max(heights.y, level))
  }
}
