import { BOOT, type Footfall } from '../sim/bootMarks'

/**
 * A coarse map of the ground: every cell names the marks that touch it. It repeats every 64 m along the stream
 * and 32 m across, so it never has to move with the player: marks further away are found, but do not reach the pixel.
 */
export const CELLS = { perMetre: 16, alongX: 1024, alongZ: 512 } as const

/** Position in the map of the cell in column i (x) and row k (z). Both sizes are powers of two. */
export const cellIndex = (i: number, k: number): number => (i & (CELLS.alongX - 1)) * CELLS.alongZ + (k & (CELLS.alongZ - 1))

const HALF_LENGTH = BOOT.length / 2 + BOOT.rim
const HALF_WIDTH = BOOT.width / 2 + BOOT.rim
/** From the middle of a cell to its corner. */
const CORNER = Math.SQRT1_2 / CELLS.perMetre

/** All cells that the mark or its rim reaches, as columns and rows. */
export const cellsOf = ({ x, z, yaw }: Pick<Footfall, 'x' | 'z' | 'yaw'>): readonly (readonly [number, number])[] => {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
  const reach = Math.hypot(HALF_LENGTH, HALF_WIDTH) + CORNER
  const cell = (v: number): number => Math.floor(v * CELLS.perMetre)
  const found: (readonly [number, number])[] = []
  for (let i = cell(x - reach); i <= cell(x + reach); i++) for (let k = cell(z - reach); k <= cell(z + reach); k++) {
    const [dx, dz] = [(i + 0.5) / CELLS.perMetre - x, (k + 0.5) / CELLS.perMetre - z]
    if (Math.abs(-sin * dx - cos * dz) < HALF_LENGTH + CORNER && Math.abs(cos * dx - sin * dz) < HALF_WIDTH + CORNER) found.push([i, k])
  }
  return found
}

/** The map itself, in the form in which the graphics card reads it. */
export class CellStamps {
  /** Two numbers of 16 bits per cell: the slots of the newest mark and the one before it, counted from 1. */
  readonly touching = new Uint8Array(CELLS.alongX * CELLS.alongZ * 4)

  /** Puts a mark on top of the others. Returns the cells that changed. */
  stamp(slot: number, mark: Pick<Footfall, 'x' | 'z' | 'yaw'>): readonly number[] {
    const { touching } = this
    const id = slot + 1
    const cells = cellsOf(mark).map(([i, k]) => cellIndex(i, k)).filter((cell) => this.idAt(cell, 0) !== id)
    for (const cell of cells) {
      touching.copyWithin(cell * 4 + 2, cell * 4, cell * 4 + 2)
      touching[cell * 4] = id & 255
      touching[cell * 4 + 1] = id >> 8
    }
    return cells
  }

  /** The slots of the marks at a spot, the newest first. */
  slotsAt(x: number, z: number): readonly number[] {
    const cell = cellIndex(Math.floor(x * CELLS.perMetre), Math.floor(z * CELLS.perMetre))
    return [this.idAt(cell, 0), this.idAt(cell, 1)].filter((id) => id > 0).map((id) => id - 1)
  }

  private idAt(cell: number, place: 0 | 1): number {
    const at = cell * 4 + place * 2
    return this.touching[at]! + this.touching[at + 1]! * 256
  }
}
