import { clamp, clamp01, lerp, smoothstep } from '../core/math'
import { CANYON, storeysAt, wallDepth, wallHeight, wallOn, wallRun, wallShare, zInRock } from './canyon'
import { bedAt, reliefAt, slantAt } from './rockFace'
import { terrainHeight } from './terrain'

/**
 * The rock of the canyon is drawn as a skin in front of the ground. The ground alone is a net seen from above: on a wall its meshes are
 * drawn out to stripes, and nothing can overhang. The skin is made in so many pieces along the stream, each of them this long, metres.
 */
export const CLIFF_PIECES = 10
export const CLIFF_PIECE = (CANYON.to - CANYON.from) / CLIFF_PIECES

/** The skin begins so deep below the foot of the wall, and ends so far behind its edge on the top of the ridge, dipping below the leaves there. Metres. */
const SKIN = { below: 0.6, behind: 1.45, dips: 0.12 } as const
/** Near the edge the rock becomes as even as the ground that one stands on: from and to which share of the height of the wall. */
const EVEN = { from: 0.95, to: 0.995 } as const
/** A bed stands upright, and all that the wall leans back is left for the step above it. No step is wider than twice this, metres. */
const LEDGE = 0.22
/** The outermost lines of a piece turn into the rock, so that nobody looks through between two pieces with other meshes, metres. */
const HEM = 0.35
/** Walls of this height were taken to share out the points, metres. */
const USUAL = 9.8
/** Low walls at the gates are less rugged, up to this height, and where there is hardly any wall the skin sinks into the ground. Metres. */
const LOW = { rugged: 3.5, sunk: 0.4, from: 0.4, to: 1.5 } as const
/** Light of the sky in the canyon: how much of it reaches the foot of a wall. */
const FOOT_LIGHT = 0.5
/** On the top the skin lies a little above the ground that it covers, metres. */
const LIFTED = 0.015

/** What the graphics card needs for every point, row by row from the foot up. */
export interface CliffPoints {
  readonly rows: number
  readonly columns: number
  readonly position: Float32Array
  readonly normal: Float32Array
  /** How deep in a crack, how pale the bed, how damp, and how much of the sky one sees from there: 0..255. */
  readonly rock: Uint8Array
  readonly index: Uint16Array
}

/** Where a row of points lies: in one of the storeys, on the ledge or behind the edge, and which share of it below them. */
interface Row { readonly part: 0 | 1 | 2 | 3; readonly share: number }
/** The rows of points, at even distances over the faces. On ledges and behind the edge fewer of them will do. */
export const cliffRows = (cell: number): readonly Row[] => {
  const upright = (part: 0 | 2, high: number): Row[] => {
    const count = Math.max(4, Math.round(high / cell))
    return Array.from({ length: count }, (_, n) => ({ part, share: 1 - Math.sqrt(1 - n / count) }))
  }
  const level = (part: 1 | 3, wide: number): Row[] => {
    const count = Math.max(2, Math.round(wide / cell / 1.6))
    return Array.from({ length: count }, (_, n) => ({ part, share: n / count }))
  }
  return [...upright(0, USUAL * 0.62), ...level(1, 0.9), ...upright(2, USUAL * 0.42), ...level(3, SKIN.behind), { part: 3, share: 1 }]
}

/** A line of points up a wall: where it begins, how high the wall is there, and how far into the rock its parts reach. */
interface Column { readonly x: number; readonly side: number; readonly ground: number; readonly high: number; readonly parts: readonly (readonly [from: number, to: number])[] }
const columnAt = (x: number, side: number): Column => {
  const run = wallRun(x, side)
  return { x, side, ground: terrainHeight(x, zInRock(x, side, 0)), high: wallHeight(x, side), parts: [...storeysAt(x, side), [run, run + SKIN.behind]] }
}

/** A point of the skin: where it is, and what the rock is like there. */
interface Point { readonly x: number; readonly y: number; readonly z: number; readonly deep: number; readonly tone: number; readonly above: number }

/** How much further into the rock the even wall is than in the middle of this bed: so much a bed that stands upright has to stand out. */
const uprightAt = ({ x, side, high }: Column, into: number, share: number, layer: number): number => {
  const { from, to } = bedAt(layer)
  const middle = clamp01(share + ((from + to) / 2 - layer) / Math.max(1, high))
  return clamp(into - wallDepth(x, side, middle, share > wallOn(side).at(x)), -LEDGE, LEDGE)
}

const pointAt = (column: Column, { part, share: within }: Row, isBelow: boolean): Point => {
  const { x, side, ground, high, parts } = column
  const [from, to] = parts[part]!
  const into = lerp(from, to, within)
  const z = zInRock(x, side, into)
  const y = isBelow ? ground - SKIN.below : terrainHeight(x, z)
  const [share, above] = [wallShare(x, side, into), y - ground]
  const layer = above + slantAt(x - CANYON.from, above, side)
  const { out, deep, tone } = reliefAt(x, layer, above, side)
  const rough = 1 - smoothstep(EVEN.from, EVEN.to, share)
  const upright = into > 0 && part !== 1 && rough > 0 ? uprightAt(column, into, share, layer) : 0
  const stands = (out + upright) * rough * Math.min(1, high / LOW.rugged)
  const sunk = (part === 3 ? SKIN.dips * smoothstep(0.4, 1, within) : 0) + LOW.sunk * (1 - smoothstep(LOW.from, LOW.to, high))
  return { x, y: y - sunk + LIFTED * (1 - rough), z: z - side * stands, deep: deep * rough, tone, above }
}

/** One piece of a wall: `n` counts from the upper gate, `side` is -1 for the left wall and 1 for the right one. One row of points between two pauses. */
export function* makeCliff(n: number, side: -1 | 1, cell: number): Generator<void, CliffPoints> {
  const lines = cliffRows(cell)
  const cells = Math.round(CLIFF_PIECE / cell)
  // One more row below the ground, and one more column at each end: they turn into the rock.
  const [rows, columns] = [lines.length + 1, cells + 3]
  const across = Array.from({ length: columns }, (_, c) => columnAt(CANYON.from + (n + (c - 1) / cells) * CLIFF_PIECE, side))
  const grid: (readonly Point[])[] = []
  for (let r = 0; r < rows; r++) {
    grid.push(across.map((column) => pointAt(column, lines[Math.max(0, r - 1)]!, r === 0)))
    yield
  }
  const count = rows * columns
  const points: CliffPoints = { rows, columns, position: new Float32Array(count * 3), normal: new Float32Array(count * 3), rock: new Uint8Array(count * 4), index: indexOf(rows, columns, side) }
  for (let r = 0; r < rows; r++) {
    writeRow(points, grid, r, side)
    yield
  }
  return points
}

const writeRow = ({ columns, position, normal, rock }: CliffPoints, grid: readonly (readonly Point[])[], r: number, side: number): void => {
  const [under, over] = [grid[Math.max(0, r - 1)]!, grid[Math.min(grid.length - 1, r + 1)]!]
  for (let c = 0; c < columns; c++) {
    const at = r * columns + c
    // The outermost columns lie behind their neighbours: same light, same look.
    const own = Math.min(columns - 2, Math.max(1, c))
    const { x, y, z, deep, tone, above } = grid[r]![own]!
    const [left, right] = [grid[r]![own - 1]!, grid[r]![own + 1]!]
    const [ax, ay, az] = [right.x - left.x, right.y - left.y, right.z - left.z]
    const [ux, uy, uz] = [over[own]!.x - under[own]!.x, over[own]!.y - under[own]!.y, over[own]!.z - under[own]!.z]
    const [nx, ny, nz] = [side * (az * uy - ay * uz), side * (ax * uz - az * ux), side * (ay * ux - ax * uy)]
    const l = Math.hypot(nx, ny, nz) || 1
    const hem = own === c ? 0 : HEM
    position.set([x, y - hem * Math.max(0, ny / l), z + side * hem * (1 - Math.max(0, ny / l))], at * 3)
    normal.set([nx / l, ny / l, nz / l], at * 3)
    const damp = clamp01(0.75 - above / 5 + deep * 0.5)
    const sky = lerp(FOOT_LIGHT, 1, smoothstep(0, USUAL, above)) * (1 - 0.55 * deep)
    rock.set([deep * 255, tone * 255, damp * 255, sky * 255], at * 4)
  }
}

const indexOf = (rows: number, columns: number, side: number): Uint16Array => {
  const index: number[] = []
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < columns - 1; c++) {
    const [a, b, up, across] = [r * columns + c, r * columns + c + 1, (r + 1) * columns + c, (r + 1) * columns + c + 1]
    // Seen from the stream the corners of a triangle go round against the clock.
    index.push(...(side < 0 ? [a, b, up, b, across, up] : [a, up, b, b, up, across]))
  }
  return Uint16Array.from(index)
}
