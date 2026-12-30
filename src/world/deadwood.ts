import { add, clamp01, lerp, scale, smoothstep, vec3 } from '../core/math'
import { noise2 } from '../core/noise'
import { between, type Random } from '../core/random'
import { makeStructures, STRUCTURES } from './structures'
import type { FallenWood, WoodSkin } from './layout'
import { rootWallOf } from './rootWall'
import type { Spot } from './site'
import { zAt } from './stream'
import { terrainHeight } from './terrain'
import type { BranchNode } from './treeSkeleton'
import { OLD_GIANTS, UPROOTED, type Uprooted } from './uprooted'
import type { Occupied } from './woods'

export interface TrunkSpec {
  readonly from: Spot
  readonly to: Spot
  readonly r: readonly [number, number]
  readonly moss: number
  /** Lift above the ground at both ends. */
  readonly lift?: readonly [number, number]
  /** Hang straight between the ends instead of following the ground. */
  readonly bridge?: boolean
  readonly bow?: number
  readonly solid?: boolean
  readonly skin?: WoodSkin
  /** The roots that were torn out of the ground stand upright at the thick end. */
  readonly uprooted?: Uprooted
}
/** Along the stream: the second number of both ends is the distance from its middle. */
type LogSpec = Omit<TrunkSpec, 'from' | 'to'> & Readonly<Record<'from' | 'to', readonly [x: number, distance: number]>>

export const LOGS: readonly LogSpec[] = [
  { from: [31.0, 4.6], to: [33.6, -1.75], r: [0.21, 0.15], moss: 0.25, bridge: true, lift: [0.1, 0.06] },
  { from: [17.2, 4.4], to: [23.4, 7.4], r: [0.19, 0.1], moss: 1, lift: [0.05, 0.6], bow: 0.1 },
  { from: [64.6, -5.2], to: [68.2, -3.0], r: [0.13, 0.1], moss: 0.6, lift: [0.1, 0.2], skin: 'smooth' },
  { from: [75.4, 7.6], to: [82.6, 8.8], r: [0.24, 0.17], moss: 0.3, lift: [0.1, 0.1], skin: 'flaked' },
  { from: [49.0, 3.4], to: [52.8, 4.6], r: [0.14, 0.09], moss: 0.5 },
  // Gorge: trunks that fell across and wedged between the walls.
  { from: [-13.2, -3.1], to: [-11.0, 2.9], r: [0.2, 0.13], moss: 0.9, bridge: true, lift: [0.1, 0.25] },
  { from: [-31.0, 3.0], to: [-29.4, -2.6], r: [0.26, 0.18], moss: 1, bridge: true, lift: [0.1, 0.1] },
  { from: [-47.4, 2.4], to: [-49.0, -2.5], r: [0.16, 0.1], moss: 0.9, bridge: true, lift: [0.3, 0.15] },
  { from: [101, -3.6], to: [103.2, 3.3], r: [0.22, 0.14], moss: 0.5, bridge: true, lift: [0.15, 0.25] },
  // Pond: a drowned trunk that reaches into the water, and wood along the shore.
  { from: [127.5, -6.6], to: [132.4, -1.4], r: [0.24, 0.12], moss: 0.5, lift: [0.1, 0.62], bridge: true, skin: 'flaked' },
  { from: [138.6, 6.4], to: [135.8, 2.6], r: [0.13, 0.05], moss: 0.3, lift: [0.05, 0.5], bridge: true },
  { from: [150.8, -2.6], to: [154.6, -3.8], r: [0.18, 0.13], moss: 0.7 },
  // Further up: trunks over the cascades and beside the beaver pond.
  { from: [-322, 2.9], to: [-320.6, -2.8], r: [0.22, 0.15], moss: 1, bridge: true, lift: [0.15, 0.2] },
  { from: [-283.5, -3], to: [-281.6, 2.8], r: [0.28, 0.19], moss: 1, bridge: true, lift: [0.1, 0.25] },
  { from: [-243.4, 6.4], to: [-236.5, 2.2], r: [0.2, 0.09], moss: 0.4, lift: [0.1, 0.5], bridge: true },
  { from: [-190.5, -7.4], to: [-185.2, -2.6], r: [0.17, 0.08], moss: 0.3, lift: [0.1, 0.35], bridge: true, skin: 'bare' },
  { from: [-141, -3.3], to: [-138.6, 3.1], r: [0.2, 0.14], moss: 0.8, bridge: true, lift: [0.1, 0.15] },
  { from: [214, 9.2], to: [221.4, 10.6], r: [0.26, 0.16], moss: 0.4, lift: [0.1, 0.1], skin: 'flaked' },
  { from: [370.4, -3.4], to: [373.2, 3.2], r: [0.24, 0.16], moss: 0.9, bridge: true, lift: [0.2, 0.15] },
  { from: [418, 3.5], to: [419.6, -3.2], r: [0.19, 0.12], moss: 0.8, bridge: true, lift: [0.15, 0.3] },
  // Old forest: giants, held up by their roots. One lies so high that the player has to crouch below it.
  { ...OLD_GIANTS[0], r: [0.56, 0.32], moss: 0.8, bridge: true, lift: [1.15, 0.35], uprooted: UPROOTED.firstGiant },
  { ...OLD_GIANTS[1], r: [0.5, 0.3], moss: 1, bridge: true, lift: [1.1, 0.2], uprooted: UPROOTED.secondGiant },
  { from: [586.4, -2.2], to: [583, -11], r: [0.42, 0.22], moss: 0.9, lift: [0.1, 0.1] },
  // The lower end: a jam behind which nobody goes.
  { from: [665, -3.6], to: [667.2, 3.3], r: [0.22, 0.14], moss: 0.5, bridge: true, lift: [0.15, 0.25] },
]

/** Room for a player who walks along a trunk. */
const CLEARANCE = 0.75

/** Tells whether something at x, z would grow through a trunk that lies across the stream, a bridge or a wall. */
export const crossings = (): Occupied => (x, z, size) =>
  STRUCTURES.some(({ from, to, reach }) => x > from - size && x < to + size && z > zAt(x, reach[0]) - size && z < zAt(x, reach[1]) + size)
  || LOGS.some(({ bridge, from, to }) => {
    if (!bridge) return false
    const [ax, az, bx, bz] = [from[0], zAt(...from), to[0], zAt(...to)]
    const [dx, dz] = [bx - ax, bz - az]
    const t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < CLEARANCE + size
  })

/** A trunk that fell, with its torn roots if they came out of the ground. */
export const layTrunk = (spec: TrunkSpec, random: Random): readonly FallenWood[] => {
  const log = makeLog(spec, random)
  return spec.uprooted ? [log, ...makeRootPlate([log.nodes[0]!, log.nodes[1]!], spec.uprooted, random)] : [log]
}

const makeLog = (spec: TrunkSpec, random: Random): FallenWood => {
  const lift = spec.lift ?? [0, 0]
  const segments = 12
  const start = vec3(spec.from[0], 0, spec.from[1])
  const end = vec3(spec.to[0], 0, spec.to[1])
  const y0 = terrainHeight(start.x, start.z)
  const y1 = terrainHeight(end.x, end.z)
  const side = between(random, -1, 1) < 0 ? -1 : 1
  const nodes = Array.from({ length: segments + 1 }, (_, i): BranchNode => {
    const t = i / segments
    const r = lerp(spec.r[0], spec.r[1], t)
    const bow = Math.sin(t * Math.PI) * (spec.bow ?? 0.05) * side
    const x = lerp(start.x, end.x, t) + bow * (end.z - start.z) * 0.3
    const z = lerp(start.z, end.z, t) - bow * (end.x - start.x) * 0.3
    const straight = lerp(y0, y1, t)
    const y = (spec.bridge ? straight : Math.max(terrainHeight(x, z), straight - 0.08)) + r * 0.7 + lerp(lift[0], lift[1], t)
    return { x, y, z, r: r * (1 + 0.08 * Math.sin(i * 2.3)) }
  })
  // The roots of an uprooted one are still there.
  return { nodes, moss: spec.moss, solid: spec.solid ?? true, form: 'trunk', torn: [!spec.uprooted, true], ...(spec.skin ? { skin: spec.skin } : {}) }
}

/**
 * What stops the player and the water in the wall of earth, in shares of its radius: a way through all of it, from its middle
 * down to one side, along the ground below the trunk, and back over the trunk. One ball as wide as the wall would also be as thick.
 */
const CORE = [[0, 0], [-0.72, -0.52], [0.72, -0.52], [0.6, 0.6], [-0.6, 0.6], [-0.72, 0]] as const

/** Torn roots around the thick end of a fallen giant: crooked arms, and the wall of earth between them. */
const makeRootPlate = ([foot, next]: readonly [BranchNode, BranchNode], spec: Uprooted, random: Random): readonly FallenWood[] => {
  const wall = rootWallOf(foot, next, spec)
  const { axis, side, up } = wall
  const arms = 34
  const clod: FallenWood = {
    moss: 0.4, solid: true, skin: 'earth', wall,
    nodes: CORE.map(([aside, above], i): BranchNode => ({
      ...add(foot, i === 0 ? scale(axis, foot.r * -0.35) : add(scale(side, aside * spec.radius), scale(up, above * spec.radius))), r: spec.thickness * 0.48,
    })),
  }
  return [clod, ...Array.from({ length: arms }, (_, n): FallenWood => {
    const angle = (n / arms) * Math.PI * 2 + between(random, -0.15, 0.15)
    const reach = foot.r * between(random, 0.7, 2.3)
    const [back, twist] = [between(random, -0.5, 0.5), between(random, -0.9, 0.9)]
    const thick = foot.r * between(random, 0.1, 0.3)
    return {
      moss: between(random, 0.2, 0.7), solid: false,
      nodes: Array.from({ length: 7 }, (__, i): BranchNode => {
        const t = i / 6
        const a = angle + twist * t * t
        const p = add(foot, add(scale(add(scale(side, Math.cos(a)), scale(up, Math.sin(a))), foot.r * 1.4 + reach * t), scale(axis, back * t + 0.09 * Math.sin(t * 8 + n))))
        return { ...p, r: lerp(thick, thick * 0.22, t) }
      }),
    }
  })]
}

/** People saw trees off lower than this, storms break them higher, metres. */
const SNAG_FROM = 1.3
export const makeStump = (x: number, distance: number, r: number, height: number, moss: number, lean = 0): FallenWood =>
  stumpAt([x, zAt(x, distance)], r, height, moss, lean)

export const stumpAt = ([x, z]: Spot, r: number, height: number, moss: number, lean = 0): FallenWood => {
  const y = terrainHeight(x, z)
  const segments = 6
  const isStanding = height > SNAG_FROM
  return {
    moss, solid: true, form: isStanding ? 'snag' : 'stump', torn: [false, isStanding],
    nodes: Array.from({ length: segments + 1 }, (_, i) => {
      const t = i / segments
      return { x: x + lean * t * height, y: y - 0.25 + (height + 0.25) * t, z, r: r * lerp(1.45, 0.92, Math.min(1, t * 2.4)) * (1 + 0.05 * Math.sin(i * 1.9)) }
    }),
  }
}

/** How much boughs in a heap sag, as a share of their height, and how far they bend to the sides, metres. */
const BOUGH = { sag: 0.45, crooked: 0.16 } as const

/** The tangle of thin branches seen at location 2. */
const makeBrush = (cx: number, distance: number, count: number, random: Random): readonly FallenWood[] =>
  Array.from({ length: count }, () => {
    const x = cx + between(random, -1.9, 1.9)
    const z = zAt(cx, distance) + between(random, -1.2, 1.2)
    const yaw = between(random, -0.7, 0.7) + (random() < 0.3 ? 1.5 : 0)
    const length = between(random, 1.4, 3.6)
    const arch = between(random, 0.15, 0.95)
    const ground = terrainHeight(x, z)
    const r = between(random, 0.008, 0.026)
    return {
      moss: 0, solid: false, form: 'bough',
      nodes: Array.from({ length: 9 }, (_, i): BranchNode => {
        const t = i / 8
        // No bough is a hoop: it bends anyhow, each in its own way, and sags under its weight. The first node stays: saved walks know it.
        const [aside, up] = [0, 5.3].map((row) => noise2(t * 3.1 + arch * 71, yaw * 13 + row) * BOUGH.crooked * Math.min(1, t * 3)) as [number, number]
        const sag = lerp(1, 1 - BOUGH.sag, smoothstep(0, 0.4, t))
        return {
          x: x + Math.cos(yaw) * length * (t - 0.5) - Math.sin(yaw) * aside, z: z + Math.sin(yaw) * length * (t - 0.5) + Math.sin(t * 5 + arch * 9) * 0.08 + Math.cos(yaw) * aside,
          y: ground + 0.05 + Math.max(0, arch * sag * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)) + up * 0.6) + Math.sin(i * 2.1) * 0.02, r: r * lerp(1, 0.25, t),
        }
      }),
    }
  })

/** Roots washed free on the bank at location 1. */
const makeRoots = (x: number, distance: number, count: number, random: Random): readonly FallenWood[] => {
  const cz = zAt(x, distance)
  return Array.from({ length: count }, (_, n) => {
    const angle = Math.PI + (n / count) * Math.PI * 1.1 + between(random, -0.2, 0.2)
    const length = between(random, 0.7, 1.7)
    return {
      moss: between(random, 0.4, 1), solid: false,
      nodes: Array.from({ length: 9 }, (_, i): BranchNode => {
        const t = i / 8
        const px = x + Math.cos(angle) * length * t + Math.sin(t * 7 + n) * 0.06
        const pz = cz + Math.sin(angle) * length * t + Math.cos(t * 6 + n) * 0.06
        return { x: px, z: pz, y: terrainHeight(px, pz) + lerp(0.16, -0.02, t) + Math.sin(t * 9 + n) * 0.02, r: lerp(0.06, 0.012, t) }
      }),
    }
  })
}

/**
 * Dead trees on the shore of the beaver pond, whose roots drowned when the water rose: x, distance, radius, height, lean. None of them stands
 * in the water: poles in the middle of a pond look put there.
 */
const SNAGS: readonly (readonly [number, number, number, number, number])[] = [
  [-229, 6.2, 0.15, 5.2, 0.06], [-221, -8, 0.11, 3.1, -0.12], [-214, 5.7, 0.2, 6.4, 0.03], [-209.5, -8, 0.09, 2.2, 0.2], [-199, 11.4, 0.13, 4.4, -0.05],
  [-193, -6.2, 0.17, 5.6, 0.04], [-187, 7.8, 0.1, 1.6, -0.1], [-181, 7, 0.14, 3.8, 0.1], [-177, 8.6, 0.12, 4.9, -0.07],
]

export const makeWood = (random: Random): readonly FallenWood[] => [
  ...LOGS.flatMap(({ from, to, ...rest }) => layTrunk({ ...rest, from: [from[0], zAt(...from)], to: [to[0], zAt(...to)] }, random)),
  ...makeStructures(random),
  ...SNAGS.map(([x, distance, r, height, lean]) => makeStump(x, distance, r, height, 0.15, lean)),
  makeStump(66.4, 1.25, 0.085, 0.42, 0, 0.06),
  makeStump(64.3, -4.3, 0.19, 2.7, 0.7, 0.07),
  makeStump(82, -6.5, 0.24, 0.45, 0.6),
  makeStump(27.5, 6.2, 0.2, 0.4, 0.8),
  makeStump(46, -5, 0.22, 0.38, 0.7),
  makeStump(19.2, -1.25, 0.075, 0.6, 0.1, -0.25),
  makeStump(533, 4.8, 0.52, 0.7, 0.9),
  makeStump(552, -5.6, 0.6, 1.1, 1),
  makeStump(579, 3.4, 0.45, 0.5, 0.8),
  // Washed-up twigs in the bend of the first photo, and the big tangle of location 2.
  ...makeBrush(12.4, 1.15, 16, random),
  ...makeBrush(17.6, -0.6, 9, random),
  ...makeBrush(56.4, 3.7, 46, random),
  ...makeBrush(101.6, 1.2, 14, random),
  // Driftwood at the upper ends of the islands, and the jam below the lake.
  ...[445.8, 463.6, 474.9, 501.6].flatMap((x) => makeBrush(x, 0.1, 13, random)),
  ...makeBrush(666, 0.2, 34, random),
  ...makeRoots(14.4, 1.65, 9, random),
  ...makeRoots(15.9, 2.65, 7, random),
]
