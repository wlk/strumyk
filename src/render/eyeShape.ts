import { EYE, signOf, SIDES, type Side } from '../player/skeleton'
import { CLOTH, type Part } from './bodyShape'
import { openness, type Shape, type Surface } from './surfaceNets'

/**
 * Lids are thin parts of a ball around the eye. Both turn around a line through the corners of the eye, the outer one of which is
 * a little higher (`askew`, radians). They reach from their edge to where the skin hides them: radians up from straight ahead.
 */
export const LID = { r: 0.0139, askew: 0.09, upper: { edge: 0.27, ends: 2.1 }, lower: { edge: -0.34, ends: -1.7 } } as const
/** Steps from corner to corner and from the edge upward, and around an eye and from its front to the back. */
const FINE = { corners: 28, rows: 14, around: 28, rings: 14 } as const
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

const lid = (side: Side, { edge, ends }: { readonly edge: number; readonly ends: number }): Surface =>
  grid(side, FINE.corners + 1, FINE.rows + 2, (column, row) => {
    const corner = (Math.PI * column) / FINE.corners
    // The first row is the inner side of the edge, right on the eye.
    const angle = edge + (ends - edge) * (Math.max(0, row - 1) / FINE.rows)
    const [x, up, ahead] = [Math.cos(corner), Math.sin(corner) * Math.sin(angle), Math.sin(corner) * Math.cos(angle)]
    const [cos, sin] = [Math.cos(LID.askew), Math.sin(LID.askew)]
    return [x * cos - up * sin, x * sin + up * cos, ahead, row === 0 ? EYE.r : LID.r]
  })

/** The upper lid closes the eye, the lower one stays where it is. */
export const lids = (skin: Shape): readonly Part[] => SIDES.flatMap((side) => (['upper', 'lower'] as const).map((which): Part => {
  const surface = lid(side, LID[which])
  return { surface, cloth: CLOTH.lids, follow: () => [which === 'upper' ? `${side}:lid` : 'head', 'head', 0], open: openness(surface, skin) }
}))

export const eyeball = (side: Side): Part => {
  const surface = grid(side, FINE.around + 1, FINE.rings + 1, (column, ring) => {
    const [around, off] = [(2 * Math.PI * column) / FINE.around, (SEEN * ring) / FINE.rings]
    return [Math.cos(around) * Math.sin(off), Math.sin(around) * Math.sin(off), Math.cos(off), EYE.r]
  })
  return { surface, cloth: CLOTH.eyes, follow: () => [`${side}:eye`, `${side}:eye`, 0], open: new Float32Array(surface.position.length / 3).fill(1) }
}
