import { levelDistance } from '../../core/math'
import { isOnCliff } from '../../world/canyon'
import { distanceToFeeder } from '../../world/feeder/place'
import type { FallenWood, Layout } from '../../world/layout'
import { distanceToWalls } from '../../world/site'
import { WORLD } from '../../world/stream'
import { SPECIES } from '../../world/treeSkeleton'
import { UPROOTED, type Uprooted } from '../../world/uprooted'
import type { TreeIndex } from '../../world/woods'

/** Side of the squares by which things in the way are looked up, metres. */
const CELL = 4
/** Radius of a boulder per unit of scale, metres. */
const BOULDER = 0.11
/** Fallen wood thicker than this is walked around, looked at every so many metres. */
const LOG = { radius: 0.08, every: 0.4 } as const
/** Thin sticks on the ground are stepped over, but not those that stand up, as in a shelter, metres. */
const STANDS = 1
/** Between two points of a way nobody may be inside of a wall, however little of it is there, metres. */
const THIN = 0.02
/** The ground that can be seen ends further out, metres. Trees stand up to about here. */
const EDGE = { x: 24, z: 104 } as const

/** A trunk, a rock, or a piece of a log, as wide as it is on the ground, metres. */
export interface Thing { readonly x: number; readonly z: number; readonly r: number }

export interface Land {
  heightAt(x: number, z: number): number
  /** Height of the water, or null where it is dry. */
  surfaceAt(x: number, z: number): number | null
}

const keyOf = (i: number, k: number): number => i * 4096 + k

/** The wall of earth and roots at the foot of a tree that a storm threw over, from one side to the other. */
const wallOfRoots = ({ foot, crown, radius, thickness }: Uprooted): readonly Thing[] => {
  const long = Math.hypot(crown[0] - foot[0], crown[1] - foot[1])
  const [dx, dz] = [-(crown[1] - foot[1]) / long, (crown[0] - foot[0]) / long]
  const parts = Math.ceil((2 * radius) / LOG.every)
  return Array.from({ length: parts + 1 }, (_, n) => {
    const aside = radius * ((2 * n) / parts - 1)
    return { x: foot[0] + dx * aside, z: foot[1] + dz * aside, r: thickness / 2 }
  })
}

const isInTheWay = ({ solid, nodes }: FallenWood): boolean => {
  const heights = nodes.map(({ y }) => y)
  return solid && (nodes.some(({ r }) => r > LOG.radius) || Math.max(...heights) - Math.min(...heights) > STANDS)
}

/** The forest as animals know it: where to go, what is in the way, what to climb. */
export class Habitat {
  private readonly cells: ReadonlyMap<number, readonly Thing[]>

  constructor(layout: Pick<Layout, 'trees' | 'boulders' | 'wood'>, readonly trees: TreeIndex, private readonly land: Land) {
    const circles: Thing[] = [
      ...layout.trees.map(({ x, z, species, scale }) => ({ x, z, r: (SPECIES[species]!.radius * 1.5 + SPECIES[species]!.footprint) * scale })),
      ...layout.boulders.map(({ x, z, scale }) => ({ x, z, r: BOULDER * scale })),
      ...layout.wood.filter(isInTheWay).flatMap(({ nodes }) => nodes.slice(1).flatMap((b, n) => {
        const a = nodes[n]!
        const parts = Math.max(1, Math.ceil(levelDistance(b, a) / LOG.every))
        return Array.from({ length: parts }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / parts, z: a.z + ((b.z - a.z) * i) / parts, r: a.r }))
      })),
      ...Object.values(UPROOTED).flatMap(wallOfRoots),
    ]
    this.cells = Map.groupBy(circles, ({ x, z }) => keyOf(Math.floor(x / CELL), Math.floor(z / CELL)))
  }

  /** Whether a wall of the canyon or the tower, the feeder or its hide is closer than this, metres. */
  isWall(x: number, z: number, room = THIN): boolean { return distanceToWalls(x, z) < room || distanceToFeeder(x, z) < room || isOnCliff(x, z, room) }

  /** Whether something this wide can stand here without touching a trunk, a rock, the feeder or its hide, a wall of the canyon or the tower. */
  isFree(x: number, z: number, room: number): boolean {
    if (x < WORLD.playMinX - EDGE.x || x > WORLD.playMaxX + EDGE.x || Math.abs(z) > EDGE.z || this.isWall(x, z, room)) return false
    const [i, k] = [Math.floor(x / CELL), Math.floor(z / CELL)]
    for (let di = -1; di <= 1; di++) for (let dk = -1; dk <= 1; dk++) {
      for (const circle of this.cells.get(keyOf(i + di, k + dk)) ?? []) {
        if ((circle.x - x) ** 2 + (circle.z - z) ** 2 < (circle.r + room) ** 2) return false
      }
    }
    return true
  }

  /** Trunks, rocks and pieces of logs whose middle is closer than this, metres. */
  thingsNear(x: number, z: number, reach: number): readonly Thing[] {
    const found: Thing[] = []
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) for (let k = Math.floor((z - reach) / CELL); k <= Math.floor((z + reach) / CELL); k++) {
      for (const thing of this.cells.get(keyOf(i, k)) ?? []) if ((thing.x - x) ** 2 + (thing.z - z) ** 2 < reach ** 2) found.push(thing)
    }
    return found
  }

  heightAt(x: number, z: number): number { return this.land.heightAt(x, z) }
  /** Ground, or water where there is some. */
  levelAt(x: number, z: number): number { return Math.max(this.land.surfaceAt(x, z) ?? -Infinity, this.land.heightAt(x, z)) }
  depthAt(x: number, z: number): number {
    const surface = this.land.surfaceAt(x, z)
    return surface === null ? 0 : Math.max(0, surface - this.land.heightAt(x, z))
  }
}
