import { clamp01, smoothstep } from '../core/math'
import { zAt } from './stream'

/**
 * The ruins on the floodplain: a tower that lost its roof.
 * It has its own axes: a runs to the right of somebody who looks out of the door,
 * and b away from the door into the building. Left and right are meant that way everywhere in the ruins.
 */
export interface Frame { readonly x: number; readonly z: number; readonly yaw: number }

export type Place = readonly [a: number, b: number]
export type Spot = readonly [x: number, z: number]

export const placeIn = ({ x, z, yaw }: Frame, a: number, b: number): Spot => {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)]
  return [x + a * c - b * s, z + a * s + b * c]
}

export const localOf = ({ x, z, yaw }: Frame, px: number, pz: number): Place => {
  const [c, s, dx, dz] = [Math.cos(yaw), Math.sin(yaw), px - x, pz - z]
  return [dx * c + dz * s, dz * c - dx * s]
}

/** The middle of the tower. Its door looks at the stream, turned a little toward people who come from upstream. */
export const TOWER = {
  x: 92.6, z: zAt(92.6, 12.1), yaw: -0.3,
  /** Half of the room inside, and the thickness of the walls. */
  inner: 2.4, wall: 0.75,
  /** Heights of the three floors above the ground. */
  floors: [0, 2.8, 5.6],
  /** Where the door is, along the front wall. */
  door: -1,
  /** Width of the stairs, which run along the back wall and then along the right one. */
  stairs: 0.95,
} as const

/** Distance from a rectangle with its middle at zero. Zero inside. */
const outside = (a: number, b: number, halfA: number, halfB: number): number => Math.hypot(Math.max(0, Math.abs(a) - halfA), Math.max(0, Math.abs(b) - halfB))

/** Everything the builders changed lies within this part of the world. */
const REACH = { minX: 84, maxX: 102, minZ: 0, maxZ: 24 } as const
/** Width of the strip around the tower where its level ground turns into the slope, metres. */
const LEVELLED = 1.5

type Height = (x: number, z: number) => number

const nearSite = (x: number, z: number): boolean => x > REACH.minX && x < REACH.maxX && z > REACH.minZ && z < REACH.maxZ

/** Levels the ground for the tower. */
export const createSite = (natural: Height): { readonly level: number; readonly height: Height } => {
  const level = natural(TOWER.x, TOWER.z) + 0.05
  const reach = TOWER.inner + TOWER.wall + 0.3
  const height: Height = (x, z) => {
    const ground = natural(x, z)
    if (!nearSite(x, z)) return ground
    const share = 1 - smoothstep(0, LEVELLED, outside(...localOf(TOWER, x, z), reach, reach))
    return ground + (level - ground) * share
  }
  return { level, height }
}

/** People walked here, from the stream to the door. */
const TRAIL: readonly Spot[] = [
  [88.2, zAt(88.2, 2.6)], placeIn(TOWER, TOWER.door - 1.6, -6.2), placeIn(TOWER, TOWER.door, -4.6), placeIn(TOWER, TOWER.door, -3),
]
const TRAIL_WIDTH = 0.75

const distanceToLine = (line: readonly Spot[], x: number, z: number): number => Math.min(...line.slice(1).map(([bx, bz], n) => {
  const [ax, az] = line[n]!
  const [dx, dz] = [bx - ax, bz - az]
  const t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))
  return Math.hypot(x - ax - dx * t, z - az - dz * t)
}))

/** 1 on the trodden trail, 0 beside it. */
export const onTrail = (x: number, z: number): number =>
  nearSite(x, z) ? 1 - smoothstep(TRAIL_WIDTH * 0.45, TRAIL_WIDTH, distanceToLine(TRAIL, x, z)) : 0

/** How far a place is from the masonry of the tower, metres. Zero on and in it. */
export const distanceToWalls = (x: number, z: number): number => {
  const reach = TOWER.inner + TOWER.wall
  return nearSite(x, z) ? outside(...localOf(TOWER, x, z), reach, reach) : Infinity
}

/** Indoors nothing grows and no leaves pile up. */
export const isIndoors = (x: number, z: number): boolean => distanceToWalls(x, z) === 0

/** Share of the loose leaves that stay: fewer where people walk, some that the wind carried into the tower, none on stairs and walls. */
export const leafShare = (x: number, z: number): number => {
  if (!isIndoors(x, z)) return 1 - 0.7 * onTrail(x, z)
  const [a, b] = localOf(TOWER, x, z)
  const { inner, stairs } = TOWER
  return Math.max(Math.abs(a), Math.abs(b)) < inner - 0.1 && b < inner - stairs - 0.1 ? 0.35 : 0
}
