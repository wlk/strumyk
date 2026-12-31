import { inParts } from '../core/curve'
import { lerp, vec3, type Vec3 } from '../core/math'
import { between, type Random } from '../core/random'
import type { FallenWood } from './layout'
import { BEAVER_DAM, bankHeight, bedHeight, islandHeight, streamDistance, zAt } from './stream'
import { terrainHeight } from './terrain'
import type { BranchNode } from './treeSkeleton'

/** Ground that is taken up by something people or beavers made. */
export interface Structure { readonly from: number; readonly to: number; readonly reach: readonly [number, number] }
/** Where the path of location 11 comes down to the water. A trail leads to it on the other side, see `trails.ts`. */
export const FOOTBRIDGE = { x: -72, reach: [-3.4, 2.4] } as const
export const LODGE = { x: -205, distance: -1.4, length: 5, width: 2.1 } as const
export const JETTY = { x: 641, reach: [-10.6, -5.2] } as const
/** Metres from the upper edge of the banks of the lake and from the shore up to the planks: a step that nobody has to climb. */
const JETTY_OVER = { edge: 0.28, shore: 0.2 } as const
export const MILL = { from: 304.4, to: 311.4, reach: [3.4, 8.6] } as const
const PLANK = { r: 0.052, length: 1.3, spacing: 0.1 } as const
/** Metres that stay free along the stream beside the footbridge, and beyond its ends. */
const BRIDGE_ROOM = { beside: 1.6, beyond: 1.6 } as const
export const STRUCTURES: readonly Structure[] = [
  { from: FOOTBRIDGE.x - BRIDGE_ROOM.beside, to: FOOTBRIDGE.x + BRIDGE_ROOM.beside, reach: [FOOTBRIDGE.reach[0] - BRIDGE_ROOM.beyond, FOOTBRIDGE.reach[1] + BRIDGE_ROOM.beyond] },
  { from: BEAVER_DAM.x - 1.8, to: BEAVER_DAM.x + 2.2, reach: [-6.4, 6.4] },
  { from: JETTY.x - 1.4, to: JETTY.x + 1.4, reach: [-13, -4] },
  { from: 299.5, to: MILL.to + 1, reach: [-4.4, MILL.reach[1] + 1] },
]
/** What the forest left room for when it grew. The footbridge stood further up then, and its gap stays: trees take their numbers one after the other, so one more there would move all others. */
export const GREW_AROUND: readonly Structure[] = [{ from: -113.6, to: -110.4, reach: [-4.5, 4.5] }, ...STRUCTURES.slice(1)]

/** Whether something of a size would stand in the footbridge, or in front of its ends. */
export const isAtFootbridge = (x: number, z: number, size: number): boolean =>
  Math.abs(x - FOOTBRIDGE.x) < PLANK.length / 2 + 0.1 + size && z > zAt(x, FOOTBRIDGE.reach[0] - 1) - size && z < zAt(x, FOOTBRIDGE.reach[1] + 1) + size

/** Straight piece of wood between two points. */
const pole = (a: Vec3, b: Vec3, r: number, moss: number, solid = true, taper = 0.9): FallenWood => ({
  moss, solid, nodes: [0, 0.5, 1].map((t): BranchNode => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), r: r * lerp(1, taper, t) })),
})

/** Two bearers with round poles across them, and a rail on one side. */
const makeDeck = (x: number, [from, to]: readonly [number, number], y: number, random: Random): readonly FallenWood[] => {
  const at = (dx: number, distance: number, up: number): Vec3 => vec3(x + dx, y + up, zAt(x, distance))
  const planks = Array.from({ length: Math.floor((to - from) / PLANK.spacing) }, (_, n) => {
    const distance = from + (n + 0.5) * PLANK.spacing
    const [left, right] = [-PLANK.length / 2 - random() * 0.07, PLANK.length / 2 + random() * 0.07]
    return pole(at(left, distance, -PLANK.r + between(random, -0.006, 0.006)), at(right, distance, -PLANK.r), PLANK.r * between(random, 0.88, 1.06), random() * 0.45)
  })
  const bearers = [-0.45, 0.45].map((dx) => pole(at(dx, from, -0.2), at(dx, to, -0.2), 0.11, 0.6))
  const posts = Array.from({ length: 4 }, (_, n) => {
    const distance = lerp(from + 0.12, to - 0.12, n / 3)
    return pole(vec3(x - 0.68, terrainHeight(x - 0.68, zAt(x, distance)) - 0.2, zAt(x, distance)), at(-0.68, distance, 0.98), 0.042, 0.3)
  })
  const rails = [0.52, 0.94].map((up) => pole(at(-0.7, from - 0.06, up), at(-0.7, to + 0.06, up + between(random, -0.03, 0.03)), 0.032, 0.2))
  return [...planks, ...bearers, ...posts, ...rails]
}

const bankAt = (x: number, distances: readonly number[]): number => Math.max(...distances.map((d) => terrainHeight(x, zAt(x, d))))

/** Gnawed sticks and mud, piled up from bank to bank. */
const makeBeaverDam = (random: Random): readonly FallenWood[] => Array.from({ length: 150 }, (_, n) => {
  const thick = n % 9 === 0
  const across = thick || random() < 0.35
  const [x, d] = [BEAVER_DAM.x + between(random, -0.75, 0.95), between(random, -1, 1) * 5.4]
  const yaw = across ? Math.PI / 2 + between(random, -0.35, 0.35) : between(random, -0.5, 0.5)
  const length = thick ? between(random, 1.6, 2.8) : between(random, 0.7, 1.9)
  const r = thick ? between(random, 0.05, 0.08) : between(random, 0.011, 0.03)
  const lift = between(random, 0, 0.09)
  const point = (t: number): BranchNode => {
    const [px, pz] = [x + Math.cos(yaw) * length * (t - 0.5), zAt(x, d) + Math.sin(yaw) * length * (t - 0.5)]
    return { x: px, z: pz, y: terrainHeight(px, pz) + r * 0.6 + lift, r: r * lerp(1, 0.7, t) }
  }
  return { moss: 0, solid: false, nodes: [0, 0.25, 0.5, 0.75, 1].map(point) }
})

/** Half length, half width and height of the lodge above the bed, metres. */
const DOME = { x: 2.35, z: 2.35, height: 1.95 } as const

/** Middle of the mound of mud. The stream bends there, so it is not straight across from the given place. */
const moundCentre = (): readonly [x: number, z: number] => {
  const [x0, z0] = [LODGE.x, zAt(LODGE.x, LODGE.distance)]
  const steps = Array.from({ length: 41 }, (_, n) => (n - 20) * 0.2)
  const spots = steps.flatMap((dx) => steps.map((dz) => ({ x: x0 + dx, z: z0 + dz, weight: islandHeight(x0 + dx, streamDistance(x0 + dx, z0 + dz)) })))
  const total = spots.reduce((sum, { weight }) => sum + weight, 0)
  return [spots.reduce((sum, { x, weight }) => sum + x * weight, 0) / total, spots.reduce((sum, { z, weight }) => sum + z * weight, 0) / total]
}

/** A dome of sticks that stands in the pond: thrown on from all sides, the lower ones reach under water. */
const makeLodge = (random: Random): readonly FallenWood[] => {
  const [cx, cz] = moundCentre()
  const foot = bedHeight(cx) - 0.1
  /** The surface of the dome over a place given in half lengths from the middle. */
  const over = (u: number, v: number, lift: number, r: number): BranchNode => {
    const [x, z] = [cx + u * DOME.x, cz + v * DOME.z]
    return { x, z, y: Math.max(terrainHeight(x, z), foot + DOME.height * Math.max(0, 1 - u * u - v * v) ** 0.62) + lift, r }
  }
  return Array.from({ length: 460 }, (_, n) => {
    const angle = random() * Math.PI * 2
    const out = Math.sqrt(between(random, 0.004, 0.86))
    const [u, v] = [Math.cos(angle) * out, Math.sin(angle) * out]
    // Most point downhill, some lie across them.
    const turn = angle + (n % 3 === 0 ? between(random, -1.5, 1.5) : between(random, -0.6, 0.6))
    const half = between(random, 0.11, 0.3)
    const r = n % 11 === 0 ? between(random, 0.035, 0.055) : between(random, 0.011, 0.03)
    const lift = r * 0.5 + between(random, 0, 0.05)
    return { moss: 0, solid: false, nodes: [-1, -0.33, 0.33, 1].map((t) => over(u + Math.cos(turn) * half * t, v + Math.sin(turn) * half * t, lift, r * (1 - 0.14 * (t + 1)))) }
  })
}

/** What is left of the water wheel, leaning against the wall. */
const makeWheel = (): readonly FallenWood[] => {
  const [x, z] = [MILL.from + 2.4, zAt(MILL.from + 2.4, MILL.reach[0] - 0.55)]
  const radius = 1.15
  const y = terrainHeight(x, z) + radius * 0.82
  const rim = (angle: number, side: number, out = radius): Vec3 => vec3(x + Math.cos(angle) * out, y + Math.sin(angle) * out * 0.97, z + side + Math.sin(angle) * out * 0.24)
  const arc = (side: number, missing: number): FallenWood => ({
    moss: 0.5, solid: true, nodes: inParts(21, (t): BranchNode => ({ ...rim(missing + t * 5.3, side), r: 0.045 })),
  })
  const spokes = [0.5, 1.5, 2.6, 3.6, 4.7].flatMap((angle) => [-0.2, 0.2].map((side) => pole(rim(angle, side, 0.05), rim(angle, side), 0.035, 0.5)))
  const paddles = Array.from({ length: 9 }, (_, n) => pole(rim(0.45 + n * 0.58, -0.3), rim(0.45 + n * 0.58, 0.3), 0.05, 0.6))
  return [arc(-0.2, 0.4), arc(0.2, 0.55), ...spokes, ...paddles, pole(rim(0, -0.5, 0), rim(0, 0.5, 0), 0.09, 0.4)]
}

export const makeStructures = (random: Random): readonly FallenWood[] => {
  const { x, reach } = FOOTBRIDGE
  const water = bedHeight(JETTY.x) + bankHeight(JETTY.x)
  return [
    ...makeDeck(x, reach, bankAt(x, [reach[0], reach[0] + 0.4, reach[1] - 0.4, reach[1]]) + 0.1, random),
    ...makeDeck(JETTY.x, JETTY.reach, Math.max(water + JETTY_OVER.edge, terrainHeight(JETTY.x, zAt(JETTY.x, JETTY.reach[0])) + JETTY_OVER.shore), random),
    ...makeBeaverDam(random), ...makeLodge(random), ...makeWheel(),
  ]
}
