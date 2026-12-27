import { add, cross, lerp, normalize, scale, vec3, type Vec3 } from '../core/math'
import { between, type Random } from '../core/random'

export interface BranchNode extends Vec3 { readonly r: number }
export interface Branch {
  readonly nodes: readonly BranchNode[]
  /** 0 = trunk, higher = thinner. */
  readonly level: number
  /** Random phase so branches do not sway in step. */
  readonly phase: number
  /** How freely the start and the end move in the wind, 0..1. */
  readonly flex: readonly [number, number]
}
export interface TwigTip { readonly position: Vec3; readonly direction: Vec3 }
export interface TreeSkeleton {
  readonly branches: readonly Branch[]
  readonly stems: readonly (readonly BranchNode[])[]
  readonly tips: readonly TwigTip[]
  readonly height: number
}

export type BarkKind = 'furrowed' | 'mossy' | 'smooth'

export interface Species {
  readonly name: string
  readonly bark: BarkKind
  readonly height: number
  readonly radius: number
  readonly stems: number
  /** Outward lean of each stem in a cluster, radians. */
  readonly spread: number
  /** Distance of stems from the middle of a cluster. */
  readonly footprint: number
  /** Sideways wander of the trunk. */
  readonly bend: number
  /** Height fraction where branches begin. */
  readonly clear: number
  readonly limbs: number
  readonly limbLength: number
  /** Angle between limb and trunk, radians. */
  readonly limbAngle: number
  /** Children per limb and per sub-branch. */
  readonly forks: readonly [number, number]
  /** Upward (+) or hanging (-) pull on fine twigs. */
  readonly lift: number
  readonly flare: number
  /** Keeps dead leaves in winter (young beech, as in the photos). */
  readonly understorey: boolean
  /** A storm broke the top off: thickness of the trunk there, as a share of its foot. */
  readonly snapped?: number
}

const base: Omit<Species, 'name' | 'bark' | 'height' | 'radius'> = {
  stems: 1, spread: 0, footprint: 0, bend: 0.06, clear: 0.35, limbs: 13, limbLength: 0.27, limbAngle: 0.85,
  forks: [6, 5], lift: 0.12, flare: 1, understorey: false,
}

export const SPECIES: readonly Species[] = [
  { ...base, name: 'oak', bark: 'furrowed', height: 21, radius: 0.27, clear: 0.34, limbs: 13, bend: 0.05 },
  { ...base, name: 'alder', bark: 'furrowed', height: 18, radius: 0.19, clear: 0.42, limbs: 12, limbLength: 0.2, bend: 0.07 },
  { ...base, name: 'lime', bark: 'mossy', height: 20, radius: 0.24, clear: 0.36, limbs: 12, bend: 0.05, limbAngle: 0.7 },
  { ...base, name: 'limeCluster', bark: 'mossy', height: 18, radius: 0.15, stems: 5, spread: 0.07, footprint: 0.42, clear: 0.42, limbs: 6, limbLength: 0.2, forks: [4, 5], limbAngle: 0.65 },
  { ...base, name: 'hornbeam', bark: 'smooth', height: 14, radius: 0.13, clear: 0.15, limbs: 15, limbLength: 0.3, limbAngle: 1.12, bend: 0.13, lift: -0.05, forks: [6, 5] },
  { ...base, name: 'beech', bark: 'smooth', height: 19, radius: 0.2, clear: 0.28, limbs: 14, limbLength: 0.27, bend: 0.06, limbAngle: 0.95 },
  { ...base, name: 'crooked', bark: 'furrowed', height: 9, radius: 0.1, clear: 0.2, limbs: 11, limbLength: 0.36, bend: 0.3, limbAngle: 1.2, lift: -0.08 },
  { ...base, name: 'sapling', bark: 'smooth', height: 5.2, radius: 0.024, clear: 0.14, limbs: 14, limbLength: 0.26, limbAngle: 1.1, bend: 0.14, forks: [4, 3], lift: 0.02, flare: 0.2, understorey: true },
  { ...base, name: 'hazel', bark: 'smooth', height: 5.4, radius: 0.03, stems: 9, spread: 0.3, footprint: 0.2, clear: 0.35, limbs: 5, limbLength: 0.24, bend: 0.1, forks: [3, 3], flare: 0.2, understorey: true },
  { ...base, name: 'pole', bark: 'smooth', height: 11, radius: 0.055, clear: 0.45, limbs: 11, limbLength: 0.2, bend: 0.12, forks: [4, 4], flare: 0.5 },
  { ...base, name: 'bush', bark: 'smooth', height: 2.1, radius: 0.013, stems: 12, spread: 0.42, footprint: 0.3, clear: 0.12, limbs: 6, limbLength: 0.34, limbAngle: 0.95, bend: 0.12, forks: [3, 3], flare: 0.1, understorey: true },
  // Trees of the photos 3, 6 and 11: an old beech that lost its top, two beeches from one foot, one with a trunk like an S, and a pair of oaks.
  { ...base, name: 'brokenBeech', bark: 'smooth', height: 9.5, radius: 0.46, clear: 0.42, limbs: 6, limbLength: 0.34, limbAngle: 1.05, bend: 0.09, lift: 0.1, flare: 1.9, snapped: 0.5 },
  { ...base, name: 'twinBeech', bark: 'smooth', height: 21, radius: 0.27, stems: 2, spread: 0.055, footprint: 0.3, clear: 0.34, limbs: 9, limbLength: 0.24, flare: 1.7 },
  { ...base, name: 'bentBeech', bark: 'smooth', height: 15, radius: 0.17, clear: 0.32, limbs: 11, limbLength: 0.26, bend: 0.34, flare: 1.4 },
  { ...base, name: 'twinOak', bark: 'furrowed', height: 19, radius: 0.23, stems: 2, spread: 0.13, footprint: 0.26, clear: 0.4, limbs: 8, limbLength: 0.24, flare: 1.3 },
]

/** Every species grows in so many different shapes. */
export const SHAPES_PER_SPECIES = 2

export const speciesIndex = (name: string): number => {
  const index = SPECIES.findIndex((s) => s.name === name)
  if (index < 0) throw new Error(`Unknown species: ${name}`)
  return index
}

const perpendicular = (dir: Vec3, angle: number): Vec3 => {
  const side = normalize(cross(dir, Math.abs(dir.y) > 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0)))
  return add(scale(side, Math.cos(angle)), scale(cross(dir, side), Math.sin(angle)))
}

interface GrowOptions {
  readonly start: Vec3; readonly direction: Vec3; readonly length: number
  readonly from: number; readonly to: number; readonly segments: number
  readonly wander: number; readonly lift: number
}

const growNodes = (o: GrowOptions, random: Random): readonly BranchNode[] => {
  const nodes: BranchNode[] = [{ ...o.start, r: o.from }]
  let dir = normalize(o.direction)
  let at = o.start
  for (let i = 1; i <= o.segments; i++) {
    const t = i / o.segments
    const kick = vec3(between(random, -1, 1) * o.wander, between(random, -0.6, 0.6) * o.wander + o.lift, between(random, -1, 1) * o.wander)
    dir = normalize(add(dir, kick))
    at = add(at, scale(dir, o.length / o.segments))
    nodes.push({ ...at, r: lerp(o.from, o.to, t ** 0.85) })
  }
  return nodes
}

const sampleNodes = (nodes: readonly BranchNode[], t: number): { readonly node: BranchNode; readonly dir: Vec3 } => {
  const f = Math.min(t, 0.999) * (nodes.length - 1)
  const i = Math.floor(f)
  const a = nodes[i]!
  const b = nodes[i + 1]!
  const u = f - i
  return {
    node: { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u), r: lerp(a.r, b.r, u) },
    dir: normalize(vec3(b.x - a.x, b.y - a.y, b.z - a.z)),
  }
}

const growStem = (species: Species, index: number, random: Random): readonly BranchNode[] => {
  const around = (index / species.stems) * Math.PI * 2 + between(random, -0.3, 0.3)
  const out = vec3(Math.cos(around), 0, Math.sin(around))
  const lean = species.spread * between(random, 0.6, 1.5)
  const single = species.stems === 1
  const height = species.height * (single ? 1 : between(random, 0.75, 1.05))
  const radius = species.radius * (single ? 1 : between(random, 0.7, 1.15))
  const start = scale(out, single ? 0 : species.footprint * between(random, 0.6, 1))
  const wave = between(random, 0, Math.PI * 2)
  const turns = between(random, 0.9, 1.7)
  const segments = 18
  return Array.from({ length: segments + 1 }, (_, i) => {
    const t = i / segments
    const sway = Math.sin(t * Math.PI * turns * 1.6 + wave) - Math.sin(wave)
    const drift = species.bend * height * 0.16 * sway * Math.min(1, t * 3)
    return {
      x: start.x + out.x * lean * height * t + Math.cos(wave * 3) * drift,
      y: height * t * Math.cos(lean),
      z: start.z + out.z * lean * height * t + Math.sin(wave * 3) * drift,
      r: species.snapped ? radius * lerp(1, species.snapped, t) : Math.max(0.006, radius * (1 - t * 0.93) ** 0.8),
    }
  })
}

/** Grow a tree from trunk to twigs. Pure data: the renderer and the colliders both read it. */
export const growTree = (species: Species, random: Random): TreeSkeleton => {
  const stems = Array.from({ length: species.stems }, (_, i) => growStem(species, i, random))
  const branches: Branch[] = stems.map((nodes) => ({ nodes, level: 0, phase: random() * 6.28, flex: [0, 0.15] as const }))
  const tips: TwigTip[] = []
  const addChild = (parent: readonly BranchNode[], t: number, length: number, angle: number, turn: number, level: number, phase: number): void => {
    const { node, dir } = sampleNodes(parent, t)
    const direction = add(scale(dir, Math.cos(angle)), scale(perpendicular(dir, turn), Math.sin(angle)))
    const from = Math.max(0.0035, node.r * (level === 1 ? 0.5 : 0.62))
    const nodes = growNodes({
      start: node, direction, length, from, to: Math.min(from, level >= 3 ? 0.0016 : 0.004),
      segments: level === 1 ? 7 : level === 2 ? 5 : 3, wander: level === 1 ? 0.16 : 0.24, lift: species.lift * (level === 1 ? 0.8 : 0.5),
    }, random)
    const flex = [[0, 0.15], [0.12, 0.5], [0.4, 0.8], [0.7, 1]][level] as [number, number]
    branches.push({ nodes, level, phase, flex })
    if (level === 3) {
      const end = nodes.at(-1)!
      tips.push({ position: vec3(end.x, end.y, end.z), direction: normalize(direction) })
      return
    }
    const forks = species.forks[level - 1]!
    for (let i = 0; i < forks; i++) {
      const at = lerp(0.28, 1, (i + random() * 0.8) / forks)
      addChild(nodes, at, length * between(random, 0.34, 0.56) * (1.15 - at * 0.4), between(random, 0.5, 1.05), random() * 6.28, level + 1, phase + random() * 1.5)
    }
  }
  for (const stem of stems) {
    const golden = random() * 6.28
    for (let i = 0; i < species.limbs; i++) {
      const u = (i + random() * 0.7) / species.limbs
      const t = lerp(species.clear, 0.97, u)
      // Longest limbs a little above the lowest ones, short ones near the top.
      const reach = species.height * species.limbLength * lerp(1, 0.3, u) * between(random, 0.7, 1.2)
      const angle = species.limbAngle * lerp(1.1, 0.6, u) * between(random, 0.85, 1.15)
      addChild(stem, t, reach, angle, golden + i * 2.4, 1, random() * 6.28)
    }
  }
  return { branches, stems, tips, height: species.height }
}
