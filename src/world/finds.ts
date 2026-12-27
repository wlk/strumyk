import { lerp } from '../core/math'
import { between, pick, type Random } from '../core/random'
import { VARIANTS, type ItemKind } from './kinds'
import type { FallenWood, ItemSpawn, TreePlacement } from './layout'
import { distanceToWalls } from './site'
import { slopeAt } from './slope'
import { halfWidth, SOURCE_X, streamDistance, WORLD } from './stream'
import { TreeIndex } from './woods'

type Find = Extract<ItemKind, 'bark' | 'fungus' | 'moss'>
interface FindPlan {
  /** Number on every metre of a trunk that lies there, and on every ten metres of the forest, below trees. */
  readonly perMetre: number
  readonly dense: number
  readonly scale: readonly [number, number]
}
/** What falls off old wood, and lies beside it. */
const FIND_PLANS: Readonly<Record<Find, FindPlan>> = {
  bark: { perMetre: 0.34, dense: 0.9, scale: [0.8, 1.35] },
  fungus: { perMetre: 0.3, dense: 0.3, scale: [0.75, 1.4] },
  moss: { perMetre: 0.26, dense: 0.8, scale: [0.8, 1.4] },
}
const KINDS = Object.keys(FIND_PLANS) as readonly Find[]

/** Thinner wood than this sheds nothing worth picking up, metres. */
const THICK = 0.1
/** From the surface of a trunk or tree to what fell off, metres. */
const ASIDE = { trunk: [0.12, 0.7], tree: [0.3, 1.1] } as const
/** From a bank steeper than this it would have slid into the stream, rise per run. */
const STEEPEST = 0.4
/** Room to the water, metres. */
const SHORE = 0.25
/** Room to every tree and to the walls of the tower, metres. */
const ROOM = 0.45
/** Trees with a crown this large shed bark. */
const GROWN = 0.95
const SECTION = 10

type Place = readonly [x: number, z: number]

/**
 * Bark, fungi and moss beside fallen trunks and below old trees. They come after all other things and have random numbers
 * of their own, so that everything else stays where it always was.
 */
export const scatterFinds = (wood: readonly FallenWood[], trees: readonly TreePlacement[], random: Random, firstId: number): readonly ItemSpawn[] => {
  const index = new TreeIndex(trees)
  const lies = ([x, z]: Place): boolean =>
    x > SOURCE_X + 3 && x < WORLD.playMaxX - 4 && Math.abs(streamDistance(x, z)) > halfWidth(x) + SHORE
    && index.isFree(x, z, ROOM) && distanceToWalls(x, z) > ROOM && slopeAt(x, z) < STEEPEST
  const spawn = (kind: Find, [x, z]: Place): Omit<ItemSpawn, 'id'> => ({
    kind, x, z, variant: Math.floor(random() * VARIANTS[kind]), yaw: random() * Math.PI * 2, scale: between(random, ...FIND_PLANS[kind].scale),
  })

  const besideTrunk = ({ nodes }: FallenWood): Place => {
    const t = random() * (nodes.length - 1)
    const [a, b] = [nodes[Math.floor(t)]!, nodes[Math.min(nodes.length - 1, Math.floor(t) + 1)]!]
    const [x, z, r] = [lerp(a.x, b.x, t % 1), lerp(a.z, b.z, t % 1), lerp(a.r, b.r, t % 1)]
    const long = Math.hypot(b.x - a.x, b.z - a.z) || 1
    const away = (r + between(random, ...ASIDE.trunk)) * (random() < 0.5 ? -1 : 1)
    return [x - ((b.z - a.z) / long) * away, z + ((b.x - a.x) / long) * away]
  }
  const belowTree = ({ x, z }: TreePlacement): Place => {
    const [angle, away] = [random() * Math.PI * 2, between(random, ...ASIDE.tree)]
    return [x + Math.cos(angle) * away, z + Math.sin(angle) * away]
  }

  const found: Omit<ItemSpawn, 'id'>[] = []
  const add = (kind: Find, place: Place): void => { if (lies(place)) found.push(spawn(kind, place)) }
  for (const trunk of wood.filter(({ solid, nodes }) => solid && nodes[0]!.r > THICK)) {
    const [from, to] = [trunk.nodes[0]!, trunk.nodes.at(-1)!]
    const long = Math.hypot(to.x - from.x, to.z - from.z)
    for (const kind of KINDS) for (let n = Math.floor(long * FIND_PLANS[kind].perMetre + random()); n > 0; n--) add(kind, besideTrunk(trunk))
  }
  const sections = Map.groupBy(trees.filter(({ scale, x, z }) => scale > GROWN && Math.abs(streamDistance(x, z)) < WORLD.corridor), ({ x }) => Math.floor(x / SECTION))
  for (const near of sections.values()) {
    for (const kind of KINDS) for (let n = Math.floor(FIND_PLANS[kind].dense + random()); n > 0; n--) add(kind, belowTree(pick(random, near)))
  }
  return found.map((item, n) => ({ id: firstId + n, ...item }))
}
