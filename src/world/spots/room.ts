import { lerp, shareAlong } from '../../core/math'
import type { FallenWood } from '../layout'
import { localOf, type Frame } from '../site'
import { streamDistance } from '../stream'
import { SPECIES } from '../treeSkeleton'
import { barrenAt, scarpEdge } from './ground'
import { wornInValley } from './path'
import { FRAMES } from './places'
import { SPOT_TREES } from './trees'

/** Whether something of this size cannot stay where the forest put it. */
export type Occupies = (x: number, z: number, size: number) => boolean

/** Room around things, metres: beside a trunk that one can walk on, beside other wood, between big trees and small ones, along ways, and at the edge of the bank. */
const ROOM = { bridge: 0.75, wood: 0.3, big: 2.6, small: 0.9, way: 0.35, edge: 1.1 } as const
/** Thinner sticks are not worth felling a tree for, metres. */
const THIN = 0.03
const TALL = 8
/** Saplings and twigs may stand closer to tall trees than anything wider than this, metres. */
const SLENDER = 0.1
/** From here on ground counts as a way or as bare, 0 to 1. */
const WORN = 0.3
/** Looked up by stretches of this length along the stream, metres. */
const CELL = 8

/** Open ground: half lengths of an ellipse, metres. */
const OPEN: readonly { readonly frame: Frame; readonly a: number; readonly b: number }[] = [
  { frame: FRAMES.clearing, a: 7.5, b: 5.6 }, { frame: FRAMES.hollow, a: 4.4, b: 2.8 }, { frame: FRAMES.bowl, a: 8.5, b: 4.2 }, { frame: FRAMES.pile, a: 3, b: 2.2 }, { frame: FRAMES.giant, a: 6.7, b: 3.1 },
]

interface Line { readonly ax: number; readonly az: number; readonly bx: number; readonly bz: number; readonly room: number }

const linesOf = ({ nodes }: FallenWood, isBridge: boolean): readonly Line[] => nodes.slice(1).map((b, n) => {
  const a = nodes[n]!
  return { ax: a.x, az: a.z, bx: b.x, bz: b.z, room: Math.max(a.r, b.r) + (isBridge ? ROOM.bridge : ROOM.wood) }
})

const distanceTo = ({ ax, az, bx, bz }: Line, x: number, z: number): number => {
  const t = shareAlong(ax, az, bx, bz, x, z)
  return Math.hypot(x - lerp(ax, bx, t), z - lerp(az, bz, t))
}

const crossesStream = ({ nodes }: FallenWood): boolean => streamDistance(nodes[0]!.x, nodes[0]!.z) * streamDistance(nodes.at(-1)!.x, nodes.at(-1)!.z) < 0

const isOpen = (x: number, z: number, size: number): boolean => OPEN.some(({ frame, a, b }) => {
  const [u, v] = localOf(frame, x, z)
  return (u / (a + size)) ** 2 + (v / (b + size)) ** 2 < 1
})

const besideTree = (x: number, z: number, size: number): boolean => SPOT_TREES.some(({ x: tx, z: tz, species, scale }) => {
  const { height, radius, footprint } = SPECIES[species]!
  return Math.hypot(tx - x, tz - z) < (radius + footprint) * scale + size + (height > TALL && size > SLENDER ? ROOM.big : ROOM.small)
})

const onWay = (x: number, z: number, size: number): boolean => {
  const reach = size + ROOM.way
  return [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].some(([dx, dz]) => Math.max(wornInValley(x + dx!, z + dz!), barrenAt(x + dx!, z + dz!)) > WORN)
}

const atEdge = (x: number, z: number, size: number): boolean => {
  const edge = scarpEdge(x)
  return edge !== null && Math.abs(streamDistance(x, z) - edge) < ROOM.edge + size
}

/** What the places of the photos need for themselves, with the wood that lies there. */
export const roomFor = (wood: readonly FallenWood[]): Occupies => {
  const cells = new Map<number, Line[]>()
  for (const piece of wood) if (piece.nodes.some(({ r }) => r > THIN)) for (const line of linesOf(piece, crossesStream(piece))) {
    const cell = Math.floor((line.ax + line.bx) / 2 / CELL)
    cells.set(cell, [...(cells.get(cell) ?? []), line])
  }
  const besideWood: Occupies = (x, z, size) => {
    const cell = Math.floor(x / CELL)
    return [cell - 1, cell, cell + 1].some((n) => cells.get(n)?.some((line) => distanceTo(line, x, z) < line.room + size))
  }
  return (x, z, size) => isOpen(x, z, size) || onWay(x, z, size) || atEdge(x, z, size) || besideTree(x, z, size) || besideWood(x, z, size)
}
