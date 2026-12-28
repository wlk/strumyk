import type { Vec3 } from '../core/math'
import { sizeOf, type Daub, type Lump } from './daub'

/** Lumps are found by squares of this size, metres. */
const CELL = 0.25
/** Room for so many squares on each side of zero, along and across the stream. */
const HALF = 1 << 15
/** Whoever is less than this below the mud is beside it or in it, not under it, metres. */
const BELOW = 0.05

const cellAt = (metres: number): number => Math.floor(metres / CELL) + HALF
const keyOf = (i: number, j: number): number => i * 2 * HALF + j

/** How the middle layer of a lump looks from above: its reach along x and z, and how it slopes. */
interface Shadow {
  readonly x: number; readonly y: number; readonly z: number
  /** An ellipse: a·dx² + 2b·dx·dz + c·dz² = 1 is its rim. */
  readonly a: number; readonly b: number; readonly c: number
  readonly slopeX: number; readonly slopeZ: number
  readonly reachX: number; readonly reachZ: number
}
const shadowOf = (lump: Lump): Shadow => {
  const { at: { x, y, z }, out: n } = lump
  const { wide, thick } = sizeOf(lump)
  const w2 = wide * wide
  const flat = thick * thick - w2
  const [xx, xz, zz] = [w2 + flat * n.x * n.x, flat * n.x * n.z, w2 + flat * n.z * n.z]
  const area = xx * zz - xz * xz
  const [a, b, c] = [zz / area, -xz / area, xx / area]
  const [yx, yz] = [flat * n.y * n.x, flat * n.y * n.z]
  return { x, y, z, a, b, c, slopeX: yx * a + yz * b, slopeZ: yx * b + yz * c, reachX: Math.sqrt(xx), reachZ: Math.sqrt(zz) }
}

/** The mud as rain and snow meet it from above: what somebody built keeps them away. */
export class MudRoof {
  private readonly cells = new Map<number, Map<Lump, Shadow>>()

  constructor(daub: Daub) {
    for (const lump of daub.all) this.follow(lump, true)
    daub.onChange((edits) => {
      for (const { before, after } of edits) {
        if (before) this.follow(before, false)
        if (after) this.follow(after, true)
      }
    })
  }

  private follow(lump: Lump, isThere: boolean): void {
    const shadow = shadowOf(lump)
    for (let i = cellAt(shadow.x - shadow.reachX); i <= cellAt(shadow.x + shadow.reachX); i++) {
      for (let j = cellAt(shadow.z - shadow.reachZ); j <= cellAt(shadow.z + shadow.reachZ); j++) {
        const key = keyOf(i, j)
        const cell = this.cells.get(key) ?? new Map<Lump, Shadow>()
        if (isThere) this.cells.set(key, cell.set(lump, shadow))
        else if (cell.delete(lump) && cell.size === 0) this.cells.delete(key)
      }
    }
  }

  /** How high the uppermost mud lies above or below a place, metres. -Infinity where there is only the sky. */
  heightAt(x: number, z: number): number {
    let highest = -Infinity
    for (const s of this.cells.get(keyOf(cellAt(x), cellAt(z)))?.values() ?? []) {
      const [dx, dz] = [x - s.x, z - s.z]
      if (s.a * dx * dx + 2 * s.b * dx * dz + s.c * dz * dz < 1) highest = Math.max(highest, s.y + s.slopeX * dx + s.slopeZ * dz)
    }
    return highest
  }

  covers({ x, y, z }: Vec3): boolean { return this.heightAt(x, z) > y + BELOW }
}
