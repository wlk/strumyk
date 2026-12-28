import { EYE, signOf, type Side } from '../../player/skeleton'
import { CLOTH, type Part } from '../bodyShape'
import type { Surface } from '../surfaceNets'

/** Steps around an eye and from its front to the back. */
const FINE = { around: 28, rings: 14 } as const
/** An eye is only made as far around as it can ever be seen, radians from the front. */
const SEEN = 2.1

/** A net of `columns` × `rows` corners around the middle of an eye. `at` tells the direction and the distance of each. */
const grid = (side: Side, columns: number, rows: number, at: (column: number, row: number) => readonly [x: number, up: number, ahead: number, r: number]): Surface => {
  const places = Array.from({ length: columns * rows }, (_, n) => at(Math.floor(n / rows), n % rows))
  const [position, normal, index]: [number[], number[], number[]] = [[], [], []]
  for (const [x, up, ahead, r] of places) {
    position.push(signOf(side) * (EYE.x + x * r), EYE.y + up * r, -EYE.ahead - ahead * r)
    normal.push(signOf(side) * x, up, -ahead)
  }
  // Counter-clockwise from outside, whatever the direction in which the columns and rows run.
  const push = (a: number, b: number, c: number): void => {
    const [p, q, s] = [a, b, c].map((corner) => position.slice(corner * 3, corner * 3 + 3)) as [number[], number[], number[]]
    const [ux, uy, uz, vx, vy, vz] = [q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!, s[0]! - p[0]!, s[1]! - p[1]!, s[2]! - p[2]!]
    const n = a * 3
    const out = (uy * vz - uz * vy) * normal[n]! + (uz * vx - ux * vz) * normal[n + 1]! + (ux * vy - uy * vx) * normal[n + 2]!
    index.push(...(out >= 0 ? [a, b, c] : [a, c, b]))
  }
  for (let column = 0; column < columns - 1; column++) for (let row = 0; row < rows - 1; row++) {
    const a = column * rows + row
    push(a, a + rows, a + rows + 1)
    push(a, a + rows + 1, a + 1)
  }
  return { position: Float32Array.from(position), normal: Float32Array.from(normal), index: Uint32Array.from(index) }
}

export const eyeball = (side: Side): Part => {
  const surface = grid(side, FINE.around + 1, FINE.rings + 1, (column, ring) => {
    const [around, off] = [(2 * Math.PI * column) / FINE.around, (SEEN * ring) / FINE.rings]
    return [Math.cos(around) * Math.sin(off), Math.sin(around) * Math.sin(off), Math.cos(off), EYE.r]
  })
  return { surface, cloth: CLOTH.eyes, follow: () => [`${side}:eye`, `${side}:eye`, 0], open: new Float32Array(surface.position.length / 3).fill(1) }
}
