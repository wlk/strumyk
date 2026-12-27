import type { Rgb } from '../../config/environment'
import { cross, lerp3, normalize, sub, vec3, type Vec3 } from '../../core/math'

/** The shader draws other details on each of them. */
export const PART = { stem: 0, top: 1, under: 2 } as const
export type Part = (typeof PART)[keyof typeof PART]

/** A skin around an axis. `row` runs along it, `turn` around it, both 0..1. What is the same all around is worked out once for each row. */
export interface Sheet {
  readonly part: Part
  readonly rows: number
  readonly sides: number
  readonly at: (row: number) => (turn: number) => Vec3
  readonly colour: (row: number) => (turn: number) => Rgb
  /** Place on the skin for details finer than the sheet: on a cap the way from its middle in radii, on a stem around and along it. */
  readonly spot: (row: number, turn: number) => readonly [u: number, v: number]
  /** Share of the light of the sky that reaches it past its own cap. */
  readonly light: (row: number) => (turn: number) => number
}

/** What one mushroom is made of. */
export interface Body {
  readonly position: Float32Array
  readonly normal: Float32Array
  readonly colour: Float32Array
  /** Place on the skin, part, light. */
  readonly skin: Float32Array
  readonly index: Uint32Array
}

/** Every body needs the same few patterns of triangles. */
const patterns = new Map<number, Uint32Array>()
const trianglesOf = (rows: number, sides: number): Uint32Array => {
  const key = rows * 1000 + sides
  const known = patterns.get(key)
  if (known) return known
  const corner = (row: number, side: number): number => row * sides + (side % sides)
  const pattern = Uint32Array.from(Array.from({ length: rows * sides }, (_, n) => {
    const [row, side] = [Math.floor(n / sides), n % sides]
    const [a, b, c, d] = [corner(row, side), corner(row, side + 1), corner(row + 1, side), corner(row + 1, side + 1)]
    return [a, b, c, b, d, c]
  }).flat())
  patterns.set(key, pattern)
  return pattern
}

/** Which way the skin looks at each of its points, from the triangles around it. The seam is no edge: both ends are the same points. */
const smoothNormals = ({ position: p, normal, index }: Body): void => {
  for (let n = 0; n < index.length; n += 3) {
    const [a, b, c] = [index[n]! * 3, index[n + 1]! * 3, index[n + 2]! * 3]
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
    for (let k = 0; k < 3; k++) {
      const at = index[n + k]! * 3
      normal[at]! += x
      normal[at + 1]! += y
      normal[at + 2]! += z
    }
  }
  for (let at = 0; at < normal.length; at += 3) {
    const long = Math.hypot(normal[at]!, normal[at + 1]!, normal[at + 2]!)
    if (long === 0) normal[at + 1] = 1
    else for (let k = 0; k < 3; k++) normal[at + k]! /= long
  }
}

const fillSheet = (body: Body, { part, rows, sides, at, colour, spot, light }: Sheet, first: number): void => {
  for (let i = 0, n = first; i <= rows; i++) {
    const row = i / rows
    const [place, paint, shine] = [at(row), colour(row), light(row)]
    for (let k = 0; k < sides; k++, n++) {
      const turn = k / sides
      const { x, y, z } = place(turn)
      const [red, green, blue] = paint(turn)
      const [u, v] = spot(row, turn)
      body.position[n * 3] = x
      body.position[n * 3 + 1] = y
      body.position[n * 3 + 2] = z
      body.colour[n * 3] = red
      body.colour[n * 3 + 1] = green
      body.colour[n * 3 + 2] = blue
      body.skin[n * 4] = u
      body.skin[n * 4 + 1] = v
      body.skin[n * 4 + 2] = part
      body.skin[n * 4 + 3] = shine(turn)
    }
  }
}

/** Joins the sheets of one mushroom. */
export const buildBody = (sheets: readonly Sheet[]): Body => {
  const corners = sheets.reduce((sum, { rows, sides }) => sum + (rows + 1) * sides, 0)
  const body: Body = {
    position: new Float32Array(corners * 3), normal: new Float32Array(corners * 3), colour: new Float32Array(corners * 3), skin: new Float32Array(corners * 4),
    index: new Uint32Array(sheets.reduce((sum, { rows, sides }) => sum + rows * sides * 6, 0)),
  }
  let [first, filled] = [0, 0]
  for (const sheet of sheets) {
    fillSheet(body, sheet, first)
    const pattern = trianglesOf(sheet.rows, sheet.sides)
    for (let n = 0; n < pattern.length; n++) body.index[filled++] = pattern[n]! + first
    first += (sheet.rows + 1) * sheet.sides
  }
  smoothNormals(body)
  return body
}

/** Three directions at right angles; `up` is the axis of a cap or a stem. */
export interface Frame { readonly origin: Vec3; readonly up: Vec3; readonly side: Vec3; readonly ahead: Vec3 }

export const frameAt = (origin: Vec3, up: Vec3, ahead: Vec3 = vec3(1, 0, 0)): Frame => {
  const side = normalize(cross(ahead, up))
  return { origin, up, side, ahead: cross(up, side) }
}

/** `out` from the axis in the direction of `turn`, 0 is ahead, and `high` along the axis. */
export const inFrame = ({ origin, up, side, ahead }: Frame, turn: number, out: number, high: number): Vec3 => {
  const angle = turn * Math.PI * 2
  const [c, s] = [Math.cos(angle) * out, Math.sin(angle) * out]
  return vec3(origin.x + up.x * high + ahead.x * c + side.x * s, origin.y + up.y * high + ahead.y * c + side.y * s, origin.z + up.z * high + ahead.z * c + side.z * s)
}

/** A bent line through three points, and its direction. */
export const bend = (a: Vec3, b: Vec3, c: Vec3) => ({
  at: (t: number): Vec3 => lerp3(lerp3(a, b, t), lerp3(b, c, t), t),
  toward: (t: number): Vec3 => normalize(lerp3(sub(b, a), sub(c, b), t)),
})

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
