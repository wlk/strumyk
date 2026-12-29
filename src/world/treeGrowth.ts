import { add, clamp01, cross, lerp, normalize, scale, smoothstep, vec3, type Vec3 } from '../core/math'
import { between, type Random } from '../core/random'
import type { Branch, BranchNode, Root, Species, TreeSkeleton, Twig, TwigTip } from './treeSkeleton'

/**
 * How trees grow, after what one can see on real ones:
 * - Where wood parts, the parts together are as thick as it was before (Leonardo da Vinci). So thickness is handed on as area.
 * - Broad-leaved trees lose their leader: the trunk ends in a few limbs of nearly the same strength that rise to the light.
 * - The thicker of two parts keeps the direction, the thinner one turns away more.
 * - Weight pulls the middle of a limb down, light pulls its end up.
 * - What stands upright branches to all sides, what lies flat to the left and right.
 * - The shade kills limbs below the crown. Stubs are left of them.
 */

/** Nodes of a trunk. The colliders of the trunks are made of them. */
const TRUNK_PARTS = 18
/** Up to here a trunk stands as its simple curve says, and from there on it sways with a wave of its own, metres. */
const SWAY = { from: 3, full: 8, share: 0.11, turns: [2.2, 3.4] } as const
/** Many stems from one stool bend outward higher up, because each looks for its own light: shares of the height. */
const ARCH = { from: 2.4, much: 0.09 } as const

const GOLDEN = Math.PI * (3 - Math.sqrt(5))
/** Something this steep counts as upright, as the y of its direction. */
const UPRIGHT = 0.72
/** What a branch is like by its level. The first is the trunk. `share` is the length of a side branch compared with the branch it grows on. */
const LEVELS = [
  { parts: TRUNK_PARTS, bare: 0, share: 0, flex: [0, 0.15] },
  { parts: 8, bare: 0.2, share: 0.46, flex: [0.12, 0.5] },
  { parts: 5, bare: 0.16, share: 0.44, flex: [0.4, 0.8] },
  { parts: 3, bare: 0.25, share: 0.4, flex: [0.7, 1] },
] as const
type Level = 1 | 2 | 3
/**
 * How far wood goes along with somebody who pushes it. A branch begins with what the wood has on which it grows, or it would come off
 * there: `freer` is the share of what is missing to a free twig that its end has gained, by level. Rods give way as soon as they are off
 * the ground, by so much per metre. Trunks that are `thick` at the foot, metres, hold, and only their thin branches do not.
 */
const GIVES = { freer: [0, 0.42, 0.62, 1], rod: 0.72, thin: 0.031, thick: 0.05 } as const
/** Limbs that carry on where the trunk parts are longer than others, so they have more branches, which are shorter in comparison. */
const TOP = { more: 3, share: 0.8, parts: 10, spread: 0.82, first: 1.5 } as const
/** Radius at the ends, metres. */
const TIP = { limb: 0.004, twig: 0.0016 } as const
/** Side branches are no thinner than this, unless the wood they grow on is, metres. */
const THIN = 0.003
/** A branch is thicker where it leaves the wood it grows on. */
const COLLAR = 1.3
/** Fine twigs on every last branch: so many, so long, metres, and their radius. */
const FINE = { each: 5, long: [0.16, 0.42], r: 0.0021 } as const
/** Dead stubs: above the heads of the players, metres. */
const STUB = { above: 2.8, long: [0.12, 0.85], r: [0.007, 0.02] } as const
/** Roots: length and thickness in radii of the trunk, how deep they end and how high they leave it, metres. */
const ROOT = { ofStump: 5, thickest: 0.085, longest: 1.6, each: 6, eachOfMany: 3, long: [2, 4], thick: [0.24, 0.4], deep: 0.7, high: 0.02, parts: 6 } as const

const UP = vec3(0, 1, 0)
export const aroundOf = (dir: Vec3, angle: number): Vec3 => {
  const side = normalize(cross(dir, Math.abs(dir.y) > 0.9 ? vec3(1, 0, 0) : UP))
  return add(scale(side, Math.cos(angle)), scale(cross(dir, side), Math.sin(angle)))
}
export const turnedBy = (dir: Vec3, angle: number, around: number): Vec3 => add(scale(dir, Math.cos(angle)), scale(aroundOf(dir, around), Math.sin(angle)))
const anyWay = (random: Random, much: number): Vec3 => vec3(between(random, -1, 1) * much, between(random, -0.7, 0.7) * much, between(random, -1, 1) * much)

export const sample = (nodes: readonly BranchNode[], t: number): { readonly node: BranchNode; readonly dir: Vec3 } => {
  const f = Math.min(t, 0.999) * (nodes.length - 1)
  const [a, b, u] = [nodes[Math.floor(f)]!, nodes[Math.floor(f) + 1]!, f % 1]
  return {
    node: { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u), r: lerp(a.r, b.r, u), gives: lerp(a.gives ?? 0, b.gives ?? 0, u) },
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
  // The first wave lies in one plane. A second one across it, or trunks look flat when one walks around them.
  const second = { phase: wave * 2.7, turns: lerp(...SWAY.turns, (turns - 0.9) / 0.8) }
  const nodes = Array.from({ length: TRUNK_PARTS + 1 }, (_, i): BranchNode => {
    const t = i / TRUNK_PARTS
    const sway = Math.sin(t * Math.PI * turns * 1.6 + wave) - Math.sin(wave)
    const drift = species.bend * height * 0.16 * sway * Math.min(1, t * 3)
    const y = height * t * Math.cos(lean)
    const across = smoothstep(SWAY.from, SWAY.full, y) * species.bend * height * SWAY.share * Math.sin(t * Math.PI * second.turns + second.phase)
    const arch = single || y < ARCH.from ? 0 : ARCH.much * height * ((y - ARCH.from) / height) ** 1.6 * (species.spread / 0.3)
    return {
      x: start.x + out.x * (lean * height * t + arch) + Math.cos(wave * 3) * drift - Math.sin(wave * 3) * across,
      y,
      z: start.z + out.z * (lean * height * t + arch) + Math.sin(wave * 3) * drift + Math.cos(wave * 3) * across,
      r: species.snapped ? radius * lerp(1, species.snapped, t) : Math.max(0.006, radius * (1 - t * 0.93) ** 0.8),
    }
  })
  return species.fork < 1 ? nodes.slice(0, Math.round(species.fork * TRUNK_PARTS) + 1) : nodes
}

/** How a bent stem hangs over: slowly at the foot, where it is thick, and more and more toward the thin end. Its end is this thick, as a share of the foot. */
const BENT = { from: 1.4, tip: 0.3 } as const

/** A stem that bends over under its own weight. It becomes as high as the plant should be, however far its end hangs down. */
const growArch = (species: Species, hangs: number, index: number, random: Random): readonly BranchNode[] => {
  const around = ((index + between(random, -0.35, 0.35)) / species.stems) * Math.PI * 2
  const [lean, arch, wave] = [species.spread * between(random, 0.4, 1.5), hangs * between(random, 0.85, 1.12), random() * 6.28]
  const [height, radius] = [species.height * between(random, 0.72, 1.05), species.radius * between(random, 0.75, 1.15)]
  // First with a length of one: how high that is shows how long it has to be.
  const way: (readonly [out: number, up: number])[] = [[0, 0]]
  for (let i = 1; i <= TRUNK_PARTS; i++) {
    const [out, up] = way.at(-1)!
    const angle = lean + arch * ((i - 0.5) / TRUNK_PARTS) ** BENT.from
    way.push([out + Math.sin(angle) / TRUNK_PARTS, up + Math.cos(angle) / TRUNK_PARTS])
  }
  const long = height / Math.max(...way.map(([, up]) => up))
  const [start, c, s] = [species.footprint * Math.sqrt(random()), Math.cos(around), Math.sin(around)]
  const nodes = way.map(([out, up], i): BranchNode => {
    const t = i / TRUNK_PARTS
    const aside = species.bend * long * 0.3 * t * Math.sin(t * 3.5 + wave)
    return { x: c * (start + out * long) - s * aside, y: up * long, z: s * (start + out * long) + c * aside, r: radius * lerp(1, BENT.tip, t) }
  })
  return species.fork < 1 ? nodes.slice(0, Math.round(species.fork * TRUNK_PARTS) + 1) : nodes
}

/** What makes limbs of one kind of tree look like that. */
export type Habit = Pick<Species, 'flat' | 'forks' | 'gnarl' | 'lift'>

export interface Limb {
  readonly start: Vec3
  readonly dir: Vec3
  readonly length: number
  /** Radius where it begins. */
  readonly r: number
  readonly level: Level
  readonly phase: number
  readonly isTop?: boolean
  /** What the wood has on which it grows, see `BranchNode`. */
  readonly gives?: number | undefined
}
/** A branch to the side, before it grows: where on its parent, how long, and which share of the area it takes. */
interface Bud { readonly at: number; readonly length: number; readonly area: number }

const budsOn = ({ length, level, isTop }: Limb, count: number, random: Random): readonly Bud[] => {
  const { bare, share } = LEVELS[level]
  const buds = Array.from({ length: count }, (_, i) => {
    const at = lerp(bare, 0.97, (i + random() * 0.8) / count)
    return { at, length: length * share * (isTop ? TOP.share : 1) * (1.12 - at * 0.6) * between(random, 0.7, 1.25) }
  })
  // What a branch needs to carry grows with the square of its length. The end of the limb needs its part as well.
  const all = buds.reduce((sum, bud) => sum + bud.length ** 2, (length * 0.3) ** 2)
  return buds.map((bud) => ({ ...bud, area: bud.length ** 2 / all }))
}

/** The way of a limb. Its area goes down by what every bud takes. */
const growLimb = ({ start, dir: first, length, r, level, isTop, gives }: Limb, buds: readonly Bud[], { gnarl, lift }: Habit, random: Random): readonly BranchNode[] => {
  const parts = isTop ? TOP.parts : LEVELS[level].parts
  const tip = Math.min(r, level === 3 ? TIP.twig : TIP.limb)
  const wander = lerp(0.07, 0.2, gnarl) * (level === 1 ? 1 : 1.25)
  const nodes: BranchNode[] = [{ ...start, r: r * COLLAR, ...(gives !== undefined && { gives }) }]
  let [at, dir, bend] = [start, normalize(first), vec3(0, 0, 0)]
  for (let i = 1; i <= parts; i++) {
    const t = i / parts
    // Bends go on for a while, kinks do not: smooth beeches have more of the first, gnarled oaks of the second.
    bend = add(scale(bend, 0.62), anyWay(random, wander * 0.8))
    const pull = lift * (lift > 0 ? lerp(-0.35, 1.6, t) : 0.8) * (1 - Math.abs(dir.y)) + (isTop ? 0.05 : 0)
    dir = normalize(add(add(dir, bend), add(anyWay(random, wander * gnarl), vec3(0, pull, 0))))
    at = add(at, scale(dir, length / parts))
    const left = 1 - buds.reduce((sum, bud) => sum + (bud.at < t ? bud.area : 0), 0)
    nodes.push({ ...at, r: Math.max(tip, r * Math.sqrt(left) * lerp(1, 0.55, t * t) * (i === parts ? 0.2 : 1)), ...(gives !== undefined && { gives: lerp(gives, 1, GIVES.freer[level] * t) }) })
  }
  return nodes
}

/** Everything that is still growing. */
interface Growing { readonly branches: Branch[]; readonly twigs: Twig[]; readonly tips: TwigTip[] }

/** Which way a bud points around the wood it grows on. */
const aroundAt = (dir: Vec3, n: number, turn: number, flat: number, random: Random): number =>
  Math.abs(dir.y) > UPRIGHT ? turn + n * GOLDEN + between(random, -0.3, 0.3) : n * Math.PI + between(random, -1, 1) * lerp(1.45, 0.22, flat)

const addLimb = (growing: Growing, limb: Limb, species: Habit, random: Random): void => {
  const { level, phase, length, isTop } = limb
  const buds = level === 3 ? [] : budsOn(limb, species.forks[level - 1]! + (isTop ? TOP.more : 0), random)
  const nodes = growLimb(limb, buds, species, random)
  growing.branches.push({ nodes, level, phase, flex: LEVELS[level].flex })
  const turn = random() * Math.PI * 2
  if (level === 3) {
    const end = nodes.at(-1)!
    growing.tips.push({ position: vec3(end.x, end.y, end.z), direction: sample(nodes, 0.6).dir })
    for (let n = 0; n < FINE.each; n++) {
      const t = n === FINE.each - 1 ? 1 : lerp(LEVELS[3].bare, 0.95, (n + random()) / FINE.each)
      const { node, dir } = sample(nodes, t)
      const way = turnedBy(dir, t === 1 ? 0.2 : between(random, 0.5, 0.95), aroundAt(dir, n, turn, species.flat, random))
      const long = Math.min(between(random, ...FINE.long), length * 0.7)
      growing.twigs.push({ from: { x: node.x, y: node.y, z: node.z, ...(limb.gives !== undefined && { gives: node.gives }) }, to: add(node, scale(add(way, vec3(0, species.lift * 0.8, 0)), long)), r: Math.min(FINE.r, node.r), phase })
    }
    return
  }
  buds.forEach((bud, n) => {
    const { node, dir } = sample(nodes, bud.at)
    const way = turnedBy(dir, between(random, 0.6, 1.05), aroundAt(dir, n, turn, species.flat, random))
    // Buds that look down get little light.
    const lit = lerp(0.55, 1, smoothstep(-0.7, 0.1, way.y))
    addLimb(growing, {
      start: vec3(node.x, node.y, node.z), dir: way, length: bud.length * lit, r: Math.max(Math.min(THIN, limb.r), Math.min(limb.r * Math.sqrt(bud.area), node.r) * (level === 2 ? 0.72 : 0.9)), level: (level + 1) as Level, phase: phase + random() * 1.5, ...(limb.gives !== undefined && { gives: node.gives }),
    }, species, random)
  })
}

/** One limb with everything on it, for wood that lies on the ground. */
export const growBough = (limb: Limb, habit: Habit, random: Random): Pick<TreeSkeleton, 'branches' | 'twigs'> => {
  const growing: Growing = { branches: [], twigs: [], tips: [] }
  addLimb(growing, limb, habit, random)
  return growing
}

/** Where the trunk ends, its area goes over to a few limbs. */
const addTops = (growing: Growing, stem: readonly BranchNode[], species: Species, random: Random): void => {
  const end = stem.at(-1)!
  const { dir } = sample(stem, 1)
  const raw = Array.from({ length: species.tops }, (_, n) => between(random, 0.7, 1.2) * (n === 0 ? TOP.first : 1))
  const all = raw.reduce((sum, share) => sum + share, 0)
  const turn = random() * Math.PI * 2
  raw.forEach((share, n) => {
    const part = share / all
    const angle = TOP.spread * (1 - part) * between(random, 0.85, 1.15)
    const r = end.r * Math.sqrt(part)
    addLimb(growing, {
      // A little below the end, so that the cut of the trunk is hidden.
      start: add(end, scale(dir, -end.r * 0.5)), dir: turnedBy(dir, angle, turn + (n / species.tops) * Math.PI * 2 + between(random, -0.35, 0.35)),
      length: ((species.height - end.y) / Math.cos(angle * 0.7)) * between(random, 0.86, 1.06), r, level: 1, phase: random() * 6.28, isTop: true, gives: end.gives,
    }, species, random)
  })
}

/** Limbs between the first ones and the fork: as thick as what the trunk loses there. */
const addSides = (growing: Growing, stem: readonly BranchNode[], species: Species, random: Random): void => {
  const turn = random() * Math.PI * 2
  const upTo = Math.min(0.97, species.fork - 0.02)
  for (let n = 0; n < species.limbs; n++) {
    const u = (n + random() * 0.7) / species.limbs
    const height = lerp(species.clear, upTo, u)
    const t = height / Math.min(1, species.fork)
    const { node, dir } = sample(stem, t)
    const above = sample(stem, t + (upTo - species.clear) / Math.min(1, species.fork) / species.limbs).node
    // In shares of the height of the whole tree: the longest ones a little above the lowest, short ones near the top.
    const reach = species.height * species.limbLength * lerp(1, 0.3, (height - species.clear) / (1 - species.clear)) * between(random, 0.7, 1.2)
    const angle = species.limbAngle * lerp(1.1, 0.6, u) * between(random, 0.85, 1.15)
    const lost = species.snapped ? node.r * 0.36 : Math.sqrt(Math.max(0, node.r ** 2 - above.r ** 2))
    addLimb(growing, { start: vec3(node.x, node.y, node.z), dir: turnedBy(dir, angle, turn + n * GOLDEN), length: reach, r: Math.min(node.r * 0.7, Math.max(0.0035, lost * 0.95)), level: 1, phase: random() * 6.28, gives: node.gives }, species, random)
  }
}

const addStubs = (growing: Growing, stem: readonly BranchNode[], species: Species, random: Random): void => {
  const top = species.clear * species.height
  for (let n = 0; n < species.stubs && top > STUB.above + 1; n++) {
    const y = lerp(STUB.above, top, (n + random()) / species.stubs)
    const { node, dir } = sample(stem, y / stem.at(-1)!.y)
    const [r, way] = [Math.min(node.r * 0.3, between(random, ...STUB.r)), turnedBy(dir, between(random, 1.05, 1.5), n * GOLDEN + random())]
    // Thick ones break off short.
    const long = node.r + between(random, ...STUB.long) * lerp(1, 0.4, r / STUB.r[1])
    const at = (s: number, bend: number): BranchNode => ({ ...add(node, add(scale(way, long * s), vec3(0, bend, 0))), r: r * lerp(COLLAR, 0.62, s) })
    growing.branches.push({ nodes: [at(0, 0), at(0.55, -0.02 * long), at(1, -0.09 * long)], level: 2, phase: random() * 6.28, flex: [0, 0.1] })
  }
}

interface RootPlan { readonly angle: number; readonly bend: number; readonly long: number; readonly thick: number; /** How high it leaves the trunk, metres. */ readonly rise: number }
/** One main root from inside the trunk into the ground, which is `ground` high, metres. */
const rootFrom = (foot: BranchNode, { angle, bend, long, thick, rise }: RootPlan, ground: (x: number, z: number) => number): readonly BranchNode[] =>
  Array.from({ length: ROOT.parts + 1 }, (_, i): BranchNode => {
    const t = i / ROOT.parts
    const [way, out] = [angle + bend * t * t, foot.r * 0.8 + long * t]
    const [x, z] = [foot.x + Math.cos(way) * out, foot.z + Math.sin(way) * out]
    return { x, y: ground(x, z) + ROOT.high + rise * (1 - t) - ROOT.deep * t ** 1.35, z, r: thick * lerp(1, 0.3, t) }
  })

/** The main roots that a stump still shows. */
export const growStumpRoots = (foot: BranchNode, ground: (x: number, z: number) => number, random: Random): readonly (readonly BranchNode[])[] =>
  Array.from({ length: ROOT.ofStump }, (_, n) => rootFrom(foot, {
    angle: ((n + between(random, -0.3, 0.3)) / ROOT.ofStump) * Math.PI * 2, bend: between(random, -0.6, 0.6),
    long: Math.min(ROOT.longest, foot.r * between(random, ...ROOT.long)), thick: Math.min(ROOT.thickest, foot.r * between(random, ...ROOT.thick)), rise: -ROOT.high,
  }, ground))

/** Main roots, from the ridges at the foot of the trunk into the ground. They dive: on a slope flat ones would hang in the air. */
const growRoots = (stems: readonly (readonly BranchNode[])[], species: Species, random: Random): readonly Root[] => {
  if (species.flare < 0.9) return []
  const count = stems.length === 1 ? ROOT.each : ROOT.eachOfMany
  return stems.flatMap(([foot], stem) => {
    const outward = Math.atan2(foot!.z, foot!.x)
    return Array.from({ length: count }, (_, n): Root => {
      // Stems from one stool have roots only on the outer side.
      const angle = stems.length === 1 ? ((n + between(random, -0.32, 0.32)) / count) * Math.PI * 2 : outward + (n - (count - 1) / 2) * between(random, 0.7, 1)
      const [long, thick, bend] = [foot!.r * between(random, ...ROOT.long), foot!.r * between(random, ...ROOT.thick), between(random, -0.6, 0.6)]
      return { stem, angle, size: thick / (foot!.r * ROOT.thick[1]), nodes: rootFrom(foot!, { angle, bend, long, thick, rise: foot!.r * 0.2 }, () => 0) }
    })
  })
}

/** Stems by their thickness: whoever walks through a hazel bends its rods aside, and nobody bends an oak. */
const giving = (nodes: readonly BranchNode[], { radius }: Species): readonly BranchNode[] => {
  const perMetre = GIVES.rod * (1 - smoothstep(GIVES.thin, GIVES.thick, radius))
  return nodes.map((node) => ({ ...node, gives: clamp01(node.y * perMetre) }))
}

/** Grow a tree from trunk to twigs. Pure data: the renderer and the colliders both read it. */
export const growTree = (species: Species, random: Random): TreeSkeleton => {
  const { arch } = species
  const stems = Array.from({ length: species.stems }, (_, i) => giving(arch === undefined ? growStem(species, i, random) : growArch(species, arch, i, random), species))
  const growing: Growing = { branches: stems.map((nodes) => ({ nodes, level: 0, phase: random() * 6.28, flex: LEVELS[0].flex })), twigs: [], tips: [] }
  for (const stem of stems) {
    addStubs(growing, stem, species, random)
    addSides(growing, stem, species, random)
    if (species.fork < 1) addTops(growing, stem, species, random)
  }
  return { ...growing, stems, roots: growRoots(stems, species, random), height: species.height }
}
