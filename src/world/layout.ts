import { clamp01, lerp, vec3 } from '../core/math'
import { between, createRandom, pick, type Random } from '../core/random'
import { fbm2 } from '../core/noise'
import { halfWidth, ravineWeight, streamDistance, WORLD, zAt } from './stream'
import { createRuins, isClearOfRuins, plantRuins, type Ruins } from './ruins'
import { distanceToWalls } from './site'
import { terrainHeight } from './terrain'
import { speciesIndex, SPECIES, type BranchNode } from './treeSkeleton'

export interface TreePlacement {
  readonly id: number
  readonly species: number
  /** Which of the grown shapes of the species to use. */
  readonly shape: number
  readonly x: number
  readonly y: number
  readonly z: number
  readonly yaw: number
  readonly scale: number
  /** Tilt of the whole tree toward +x and +z, radians. */
  readonly leanX: number
  readonly leanZ: number
}

export interface FallenWood {
  readonly nodes: readonly BranchNode[]
  readonly moss: number
  /** Thin brush is only drawn; thick wood also collides and blocks water. */
  readonly solid: boolean
}

export type ItemKind = 'rock' | 'stick' | 'branch' | 'shovel'
export interface ItemSpawn {
  readonly id: number
  readonly kind: ItemKind
  readonly variant: number
  readonly x: number
  readonly z: number
  readonly yaw: number
  readonly scale: number
}

/** Big rock that nobody can move. */
export interface BoulderPlacement {
  readonly variant: number
  readonly x: number
  readonly y: number
  readonly z: number
  readonly yaw: number
  readonly scale: number
}

/** Where somebody may have left the shovel. */
export interface ShovelSpot { readonly x: number; readonly z: number; readonly yaw: number }

export interface Layout {
  readonly boulders: readonly BoulderPlacement[]
  readonly shovelSpots: readonly ShovelSpot[]
  readonly trees: readonly TreePlacement[]
  readonly wood: readonly FallenWood[]
  readonly items: readonly ItemSpawn[]
  readonly ruins: Ruins
}

export const SHAPES_PER_SPECIES = 2
export const VARIANTS: Record<ItemKind, number> = { rock: 6, stick: 6, branch: 5, shovel: 1 }

type HeroTree = readonly [species: string, x: number, distance: number, scale: number, leanX: number, leanZ: number, yaw: number]

/** Trees recognisable in the photos. Distances are from the stream centre, + is the right bank. */
const HERO_TREES: readonly HeroTree[] = [
  // Location 1, looking downstream: two trunks on the right bank, lime cluster on the left.
  ['alder', 14.4, 1.75, 1, -0.06, -0.17, 0.4],
  ['lime', 15.9, 2.75, 1, 0.02, 0.02, 2.1],
  ['limeCluster', 21.8, -2.2, 1.1, 0, 0.02, 1.2],
  ['sapling', 12.2, -2.7, 0.8, 0, 0.05, 0.3],
  ['pole', 17.4, -1.75, 0.8, 0.12, 0.5, 5],
  ['hornbeam', 20.6, 4.9, 0.75, -0.1, -0.75, 1.9],
  // Location 1, further down: hazels beside the log that crosses the stream.
  ['hazel', 31.4, -1.7, 1, 0.1, 0.12, 0],
  ['hazel', 33.9, -2.0, 0.9, 0.18, 0.1, 2],
  ['pole', 36.4, -2.5, 0.9, 0.1, 0.35, 1],
  // Location 2: leaning pair with mossy feet, crooked dark tree, big oaks past the bend.
  ['crooked', 64.0, -1.75, 1.1, 0.24, 0.12, 0.7],
  ['oak', 62.0, -4.7, 1.05, -0.16, -0.1, 3],
  ['oak', 63.0, -5.6, 1, -0.02, 0, 4.1],
  ['sapling', 64.9, -3.7, 0.9, 0, 0, 2],
  ['oak', 70.2, 2.6, 1.05, -0.2, 0.03, 5.1],
  ['oak', 72.6, 4.9, 1.15, 0, 0, 0.9],
  ['lime', 71.4, 3.5, 0.9, -0.05, 0.02, 1.7],
  ['hornbeam', 78, -3.1, 1.2, 0.03, 0.05, 0.2],
  ['sapling', 75.2, 2.9, 1, 0, 0, 5],
  ['sapling', 57.8, -2.4, 0.85, 0, 0, 1],
]

const MIX: Record<'ravine' | 'plain', readonly (readonly [string, number])[]> = {
  ravine: [['lime', 0.17], ['alder', 0.17], ['oak', 0.1], ['hornbeam', 0.18], ['pole', 0.24], ['sapling', 0.15], ['hazel', 0.08], ['limeCluster', 0.03]],
  plain: [['oak', 0.2], ['alder', 0.13], ['hornbeam', 0.18], ['beech', 0.14], ['crooked', 0.05], ['pole', 0.2], ['sapling', 0.15], ['hazel', 0.07]],
}

const chooseSpecies = (mix: readonly (readonly [string, number])[], roll: number): string => {
  let left = roll * mix.reduce((sum, [, w]) => sum + w, 0)
  for (const [name, weight] of mix) if ((left -= weight) <= 0) return name
  return mix[0]![0]
}

/** Lowest ground under the foot of a tree, so nothing hangs in the air on a slope. */
const footing = (name: string, x: number, z: number, scale: number): number => {
  const species = SPECIES[speciesIndex(name)]!
  const reach = (species.footprint + species.radius * 1.3) * scale
  return Math.min(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => terrainHeight(x + a! * reach, z + b! * reach))) - 0.03
}

const placeTree = (id: number, [name, x, distance, scale, leanX, leanZ, yaw]: HeroTree): TreePlacement => {
  const z = zAt(x, distance)
  return { id, species: speciesIndex(name), shape: id % SHAPES_PER_SPECIES, x, y: footing(name, x, z, scale), z, yaw, scale, leanX, leanZ }
}

interface LogSpec {
  readonly from: readonly [x: number, distance: number]
  readonly to: readonly [x: number, distance: number]
  readonly r: readonly [number, number]
  readonly moss: number
  /** Lift above the ground at both ends. */
  readonly lift?: readonly [number, number]
  /** Hang straight between the ends instead of following the ground. */
  readonly bridge?: boolean
  readonly bow?: number
  readonly solid?: boolean
}

const LOGS: readonly LogSpec[] = [
  { from: [31.0, 4.6], to: [33.6, -1.75], r: [0.21, 0.15], moss: 0.25, bridge: true, lift: [0.1, 0.06] },
  { from: [31.6, 3.3], to: [29.6, 1.5], r: [0.06, 0.03], moss: 0.1, bow: 0.12 },
  { from: [17.2, 4.4], to: [23.4, 7.4], r: [0.19, 0.1], moss: 1, lift: [0.05, 0.6], bow: 0.1 },
  { from: [16.0, 5.6], to: [21.6, 5.4], r: [0.07, 0.03], moss: 0.8, lift: [0, 0.35] },
  { from: [16.6, 6.6], to: [20.2, 4.2], r: [0.08, 0.03], moss: 0.9, lift: [0.1, 0.25] },
  { from: [12.6, 0.75], to: [14.3, 1.5], r: [0.05, 0.09], moss: 0.9, lift: [0.03, 0.12], bow: 0.06 },
  { from: [7.4, -4.6], to: [9.2, -3.8], r: [0.09, 0.07], moss: 0.5 },
  { from: [64.6, -5.2], to: [68.2, -3.0], r: [0.13, 0.1], moss: 0.6, lift: [0.1, 0.2] },
  { from: [68.0, 1.7], to: [71.0, 3.1], r: [0.06, 0.05], moss: 0, bow: 0.14 },
  { from: [75.4, 7.6], to: [82.6, 8.8], r: [0.24, 0.17], moss: 0.3, lift: [0.1, 0.1] },
  { from: [77.8, 6.6], to: [81.2, 9.6], r: [0.1, 0.06], moss: 0.2, lift: [0.1, 0.5] },
  { from: [49.0, 3.4], to: [52.8, 4.6], r: [0.14, 0.09], moss: 0.5 },
  // Old wood already lying in the shallow stream of location 2.
  { from: [65.2, -0.7], to: [66.9, 0.35], r: [0.045, 0.03], moss: 0, bow: 0.05 },
  { from: [63.6, 0.2], to: [64.8, -0.15], r: [0.05, 0.035], moss: 0 },
  // Gorge: trunks that fell across and wedged between the walls.
  { from: [-13.2, -3.1], to: [-11.0, 2.9], r: [0.2, 0.13], moss: 0.9, bridge: true, lift: [0.1, 0.25] },
  { from: [-31.0, 3.0], to: [-29.4, -2.6], r: [0.26, 0.18], moss: 1, bridge: true, lift: [0.1, 0.1] },
  { from: [-38.5, -2.2], to: [-36.6, -0.9], r: [0.09, 0.05], moss: 0.8 },
  { from: [-47.4, 2.4], to: [-49.0, -2.5], r: [0.16, 0.1], moss: 0.9, bridge: true, lift: [0.3, 0.15] },
  { from: [101, -3.6], to: [103.2, 3.3], r: [0.22, 0.14], moss: 0.5, bridge: true, lift: [0.15, 0.25] },
  // Pond: a drowned trunk that reaches into the water, and wood along the shore.
  { from: [127.5, -6.6], to: [132.4, -1.4], r: [0.24, 0.12], moss: 0.5, lift: [0.1, 0.62], bridge: true },
  { from: [138.6, 6.4], to: [135.8, 2.6], r: [0.13, 0.05], moss: 0.3, lift: [0.05, 0.5], bridge: true },
  { from: [150.8, -2.6], to: [154.6, -3.8], r: [0.18, 0.13], moss: 0.7 },
  // Jams that close the view at both ends of the walk.
  { from: [-65.4, -3.4], to: [-63.6, 3.2], r: [0.24, 0.15], moss: 0.8, bridge: true, lift: [0.2, 0.2] },
  { from: [171, -3.6], to: [173.2, 3.3], r: [0.22, 0.14], moss: 0.5, bridge: true, lift: [0.15, 0.25] },
]

/** Room for a player who walks along a trunk. */
const CLEARANCE = 0.75

/** Whether something at x, z would grow through a trunk that lies across the stream. */
const overBridge = (x: number, z: number, size: number): boolean =>
  LOGS.some(({ bridge, from, to }) => {
    if (!bridge) return false
    const [ax, az, bx, bz] = [from[0], zAt(...from), to[0], zAt(...to)]
    const [dx, dz] = [bx - ax, bz - az]
    const t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < CLEARANCE + size
  })

const TREE_COUNT = 1450

const scatterTrees = (heroes: readonly TreePlacement[], random: Random): readonly TreePlacement[] => {
  const trees = [...heroes]
  for (let attempt = 0; attempt < 24000 && trees.length < TREE_COUNT; attempt++) {
    const x = between(random, WORLD.minX - 38, WORLD.maxX + 36)
    // More trees near the path the player walks.
    const z = (random() < 0.5 ? 26 : 56) * between(random, -1, 1)
    const distance = Math.abs(streamDistance(x, z))
    const name = chooseSpecies(MIX[random() < ravineWeight(x) ? 'ravine' : 'plain'], random())
    const species = SPECIES[speciesIndex(name)]!
    const big = species.height > 12
    if (distance < halfWidth(x) + (big ? 1.5 : 0.8)) continue
    if (fbm2(x * 0.09, z * 0.09, 2) < -0.24 && distance < 14) continue // small clearings
    const gap = big ? 2.4 : 1.2
    if (trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < gap * gap)) continue
    const shape = random() < 0.5 ? 0 : 1
    const yaw = random() * Math.PI * 2
    const scale = between(random, 0.78, 1.18)
    const [leanX, leanZ] = [between(random, -1, 1) * 0.09, between(random, -1, 1) * 0.09]
    if (overBridge(x, z, (species.footprint + species.radius) * scale)) continue
    trees.push({ id: trees.length, species: speciesIndex(name), shape, x, y: footing(name, x, z, scale), z, yaw, scale, leanX, leanZ })
  }
  return trees
}

const makeLog = (spec: LogSpec, random: Random): FallenWood => {
  const [x0, d0] = spec.from
  const [x1, d1] = spec.to
  const lift = spec.lift ?? [0, 0]
  const segments = 12
  const start = vec3(x0, 0, zAt(x0, d0))
  const end = vec3(x1, 0, zAt(x1, d1))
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
  return { nodes, moss: spec.moss, solid: spec.solid ?? true }
}

const makeStump = (x: number, distance: number, r: number, height: number, moss: number, lean = 0): FallenWood => {
  const z = zAt(x, distance)
  const y = terrainHeight(x, z)
  const segments = 6
  return {
    moss, solid: true,
    nodes: Array.from({ length: segments + 1 }, (_, i) => {
      const t = i / segments
      return { x: x + lean * t * height, y: y - 0.25 + (height + 0.25) * t, z, r: r * lerp(1.45, 0.92, Math.min(1, t * 2.4)) * (1 + 0.05 * Math.sin(i * 1.9)) }
    }),
  }
}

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
      moss: 0, solid: false,
      nodes: Array.from({ length: 9 }, (_, i): BranchNode => {
        const t = i / 8
        return {
          x: x + Math.cos(yaw) * length * (t - 0.5), z: z + Math.sin(yaw) * length * (t - 0.5) + Math.sin(t * 5 + arch * 9) * 0.08,
          y: ground + 0.05 + arch * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)) + Math.sin(i * 2.1) * 0.02, r: r * lerp(1, 0.25, t),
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

const makeWood = (random: Random): readonly FallenWood[] => [
  ...LOGS.map((spec) => makeLog(spec, random)),
  makeStump(66.4, 1.25, 0.085, 0.42, 0, 0.06),
  makeStump(64.3, -4.3, 0.19, 2.7, 0.7, 0.07),
  makeStump(82, -6.5, 0.24, 0.45, 0.6),
  makeStump(27.5, 6.2, 0.2, 0.4, 0.8),
  makeStump(46, -5, 0.22, 0.38, 0.7),
  makeStump(19.2, -1.25, 0.075, 0.6, 0.1, -0.25),
  // Washed-up twigs in the bend of the first photo, and the big tangle of location 2.
  ...makeBrush(12.4, 1.15, 16, random),
  ...makeBrush(17.6, -0.6, 9, random),
  ...makeBrush(56.4, 3.7, 46, random),
  ...makeBrush(-64.2, 0.3, 30, random),
  ...makeBrush(101.6, 1.2, 14, random),
  ...makeBrush(171.5, 0.2, 34, random),
  ...makeRoots(14.4, 1.65, 9, random),
  ...makeRoots(15.9, 2.65, 7, random),
]

interface ItemPlan { readonly kind: ItemKind; readonly perPart: number; readonly reach: readonly [number, number]; readonly scale: readonly [number, number] }
const ITEM_PLANS: readonly ItemPlan[] = [
  { kind: 'rock', perPart: 38, reach: [0.2, 3.4], scale: [0.62, 1.5] },
  { kind: 'stick', perPart: 32, reach: [0.6, 6], scale: [0.75, 1.25] },
  { kind: 'branch', perPart: 8, reach: [1.4, 6], scale: [0.8, 1.15] },
]
/** Gorge, location 1, location 2, pond: each gets its own share. */
const PARTS: readonly (readonly [number, number])[] = [[WORLD.playMinX + 2, -1], [2, 47], [47, 93], [93, WORLD.playMaxX - 2]]

const scatterItems = (trees: readonly TreePlacement[], random: Random): readonly ItemSpawn[] => {
  const items: ItemSpawn[] = []
  for (const plan of ITEM_PLANS) for (const [from, to] of PARTS) {
    for (let placed = 0, tries = 0; placed < plan.perPart && tries < 2000; tries++) {
      const x = between(random, from, to)
      const reach = lerp(plan.reach[0], plan.reach[1], random() ** 1.4)
      const z = zAt(x, reach * (random() < 0.5 ? -1 : 1))
      const clearance = plan.kind === 'branch' ? 1.1 : 0.5
      if (trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < clearance * clearance)) continue
      items.push({
        id: items.length, kind: plan.kind, variant: Math.floor(random() * VARIANTS[plan.kind]), x, z,
        yaw: pick(random, [0, 1.3, 2.2, 3.6, 4.4, 5.5]) + between(random, -0.5, 0.5), scale: between(random, ...plan.scale),
      })
      placed++
    }
  }
  return items
}

/** Mossy blocks: many in the gorge, piled at the falls, a few further down. */
const placeBoulders = (trees: readonly TreePlacement[], random: Random): readonly BoulderPlacement[] => {
  const place = (x: number, distance: number, scale: number): BoulderPlacement => {
    const z = zAt(x, distance)
    return { variant: Math.floor(random() * VARIANTS.rock), x, z, y: terrainHeight(x, z) + 0.022 * scale, yaw: random() * 6.28, scale }
  }
  const gorge = Array.from({ length: 74 }, () => {
    const x = between(random, WORLD.playMinX - 6, -1)
    return place(x, (halfWidth(x) * between(random, 0.75, 1.5) + random() ** 2 * 5) * (random() < 0.5 ? -1 : 1), between(random, 1.7, 5.2))
  })
  const elsewhere = Array.from({ length: 26 }, () => {
    const x = between(random, 24, WORLD.playMaxX)
    return place(x, (halfWidth(x) + between(random, 0.5, 7)) * (random() < 0.5 ? -1 : 1), between(random, 1.5, 3.4))
  })
  return [...gorge, ...elsewhere].filter((b) => trees.every((t) => Math.hypot(t.x - b.x, t.z - b.z) > 0.35 + b.scale * 0.14))
}

const SHOVEL_SPOTS: readonly (readonly [x: number, distance: number])[] = [[-41, -2.6], [-20.5, 2.2], [26.5, -4.4], [45.5, 3.6], [84.5, -4.2], [113, 3.4], [134, 7.2]]

/** The nearest free place to each planned spot. */
const placeShovelSpots = (trees: readonly TreePlacement[], boulders: readonly BoulderPlacement[]): readonly ShovelSpot[] =>
  SHOVEL_SPOTS.map(([x0, distance], n) => {
    const free = (x: number, z: number): boolean => trees.every((t) => Math.hypot(t.x - x, t.z - z) > 0.8) && boulders.every((b) => Math.hypot(b.x - x, b.z - z) > 1)
    const x = Array.from({ length: 24 }, (_, i) => x0 + (i % 2 ? 1 : -1) * i * 0.15).find((at) => free(at, zAt(at, distance))) ?? x0
    return { x, z: zAt(x, distance), yaw: n * 1.7 }
  })

/** The forest grew first: only what stands in the way of the ruins is taken out, everything else stays where it always was. */
const makeRoom = (trees: readonly TreePlacement[]): readonly TreePlacement[] => {
  const left = trees.filter(isClearOfRuins).map((tree, id) => ({ ...tree, id }))
  return [...left, ...plantRuins(left.length)]
}

const BOULDER_ROOM = 0.8

export const createLayout = (seed = 7): Layout => {
  const random = createRandom(seed)
  const trees = scatterTrees(HERO_TREES.map((hero, id) => placeTree(id, hero)), random)
  const boulders = placeBoulders(trees, random)
  const { ruins, wood } = createRuins()
  return {
    trees: makeRoom(trees), wood: [...makeWood(random), ...wood], items: scatterItems(trees, random), boulders: boulders.filter(({ x, z }) => distanceToWalls(x, z) > BOULDER_ROOM),
    shovelSpots: placeShovelSpots(trees, boulders), ruins,
  }
}
