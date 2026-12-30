import { clamp, quatFromYaw, vec3 } from '../core/math'
import { Rolling } from '../core/rolling'
import { TILE, type PhysicsWorld } from '../physics/physicsWorld'
import type { StreamWater } from '../sim/streamWater'
import type { Ground } from '../world/ground'
import { MESH } from '../world/land/net'
import { rangeAt } from '../world/land/range'
import type { FallenWood, ItemSpawn, Layout, TreePlacement } from '../world/layout'
import type { Solid } from '../world/ruins'
import { WORLD } from '../world/stream'
import { prepareLand, terrainHeight } from '../world/terrain'
import { isSpareStone, thingOf } from '../world/thingNumbers'
import { trunkPieces } from '../world/treeShapes'
import type { LyingThing } from './savedWalk'

/** The land beside the diggable grid is as solid as far as the player gets, and so much further for things that roll: metres. */
const LAND = { overlap: 0.5, beyond: 12 } as const
/** Everything closer than this is there: trunks to bump into, things to pick up, water. */
export const PREPARED = 96
/** Rows of the ground and things done in one portion. */
const COLUMNS_AT_ONCE = 2
const SOLIDS_AT_ONCE = 24

/** The part of the layout that belongs to one section of the stream. */
interface Section {
  readonly wood: readonly FallenWood[]
  readonly trees: readonly TreePlacement[]
  readonly boulders: Layout['boulders']
  readonly items: readonly ItemSpawn[]
  readonly walls: readonly Solid[]
}

const LENGTH = TILE * WORLD.cell
const NOWHERE = -1
const sectionOf = (x: number): number => Math.floor((x - WORLD.minX) / LENGTH)
/** How far from the axis of the world the ground is solid on one side, metres: at a knot of the net of the land. */
const solidTo = (x: number, side: number): number => Math.ceil((Math.max(rangeAt(x, side), rangeAt(x + LENGTH, side)) + LAND.beyond) / MESH) * MESH
const withinReach = ({ x, z }: TreePlacement): boolean => x >= WORLD.minX && x <= WORLD.maxX && Math.abs(z) <= rangeAt(x, Math.sign(z)) + LAND.beyond

/** `placeOf` tells where along the stream a thing comes to life, or null if it does not lie in the forest at all. */
const divide = ({ wood, trees, boulders, items, ruins, feeder }: Layout, placeOf: (item: ItemSpawn) => number | null): ((n: number) => Section) => {
  const parts = {
    wood: Map.groupBy(wood.filter((w) => w.solid), (w) => sectionOf(w.nodes[0]!.x)), trees: Map.groupBy(trees.filter(withinReach), (t) => sectionOf(t.x)),
    boulders: Map.groupBy(boulders, (b) => sectionOf(b.x)), items: Map.groupBy(items, (i) => { const x = placeOf(i); return x === null ? NOWHERE : sectionOf(x) }),
    walls: Map.groupBy([...ruins.solids, ...feeder.solids], ({ center }) => sectionOf(center.x)),
  }
  return (n) => ({
    wood: parts.wood.get(n) ?? [], trees: parts.trees.get(n) ?? [], boulders: parts.boulders.get(n) ?? [], items: parts.items.get(n) ?? [], walls: parts.walls.get(n) ?? [],
  })
}

/** Stones that somebody asked for on an earlier walk. The forest has no place of its own for them: they belong where they were left. */
const sparesAmong = (layout: Layout, lying: readonly LyingThing[]): readonly ItemSpawn[] => lying.filter(({ id }) => isSpareStone(layout, id))
  .map(({ id, position: { x, z } }) => ({ ...thingOf(layout, id)!, x, z, yaw: 0 }))

/** What the player can touch comes to life section by section while they walk, and stays from then on. */
export class Surroundings {
  private readonly sections: Rolling<true>
  private readonly layoutOf: (n: number) => Section
  /** Things from an earlier walk that lie in sections which are not there yet. */
  private readonly left: Map<number, LyingThing>

  /** `lying` and `carried` are the things that an earlier walk has moved. */
  constructor(layout: Layout, private readonly physics: PhysicsWorld, private readonly ground: Ground, private readonly water: StreamWater, private readonly inflow: () => number,
    lying: readonly LyingThing[] = [], carried: ReadonlySet<number> = new Set()) {
    this.left = new Map(lying.map((thing) => [thing.id, thing]))
    // The very end of the stream belongs to the last section.
    const places = new Map(lying.map(({ id, position }) => [id, clamp(position.x, WORLD.minX, WORLD.maxX - LENGTH / 2)]))
    this.layoutOf = divide({ ...layout, items: [...layout.items, ...sparesAmong(layout, lying)] }, ({ id, x }) => (carried.has(id) ? null : places.get(id) ?? x))
    this.sections = new Rolling({
      from: WORLD.minX, size: LENGTH, count: Math.ceil((ground.nx - 1) / TILE), reach: PREPARED, keep: Infinity, make: (n) => this.prepare(n),
    })
    physics.followGround(ground)
  }

  /** Things that wait for the player to come near again. A stone that another player of the room has moved is here before its section. */
  get waiting(): readonly LyingThing[] { return [...this.left.values()].filter(({ id }) => !this.physics.items.has(id)) }

  /** One small portion of work per step is enough to stay ahead of a running player. Whatever is faster needs more of them. */
  follow(x: number, portions = 1): void {
    this.sections.follow(x)
    let left = portions
    this.sections.work(() => --left <= 0)
  }

  /** All of it at once: at the start, or after a jump to another place. Returns whether anything was missing. */
  complete(x: number): boolean {
    this.sections.follow(x)
    if (this.sections.isComplete) return false
    this.sections.work(() => false)
    return true
  }

  private *prepare(n: number): Generator<void, true> {
    const { physics, ground, water } = this
    const first = n * TILE
    for (let i = first; i <= first + TILE; i += COLUMNS_AT_ONCE) {
      ground.prepare(i, i + COLUMNS_AT_ONCE)
      yield
    }
    physics.addGroundTile(ground, n)
    yield
    yield* this.addLand(n)
    yield* this.addSolids(this.layoutOf(n))
    physics.groundAppeared(WORLD.minX + n * LENGTH, WORLD.minX + (n + 1) * LENGTH)
    water.open(first, Math.min(ground.nx, first + TILE), this.inflow())
    yield
    const { items } = this.layoutOf(n)
    if (this.layDown(items)) yield
    for (const spawn of items) if (!physics.items.has(spawn.id)) {
      this.drop(spawn)
      yield
    }
    return true
  }

  /** The land on both sides, on the very triangles that are drawn. */
  private *addLand(n: number): Generator<void> {
    const [minX, maxX, inner] = [WORLD.minX + n * LENGTH, WORLD.minX + (n + 1) * LENGTH, WORLD.halfZ - LAND.overlap]
    for (const [minZ, maxZ] of [[-solidTo(minX, -1), -inner], [inner, solidTo(minX, 1)]] as const) {
      const area = { minX, maxX, minZ, maxZ }
      yield* prepareLand(area)
      this.physics.addGround(terrainHeight, area, MESH)
      yield
    }
  }

  private *addSolids({ wood, trees, boulders, walls }: Section): Generator<void> {
    const { physics } = this
    let done = 0
    for (const { nodes } of wood) for (let i = 1; i < nodes.length; i++) {
      const [a, b] = [nodes[i - 1]!, nodes[i]!]
      physics.addCapsule(a, b, (a.r + b.r) / 2, { type: 'wood' })
      if (++done % SOLIDS_AT_ONCE === 0) yield
    }
    for (const boulder of boulders) {
      physics.addBoulder(boulder)
      if (++done % SOLIDS_AT_ONCE === 0) yield
    }
    for (const tree of trees) for (const { a, b, radius } of trunkPieces(tree)) {
      physics.addCapsule(a, b, radius, { type: 'tree', id: tree.id })
      if (++done % SOLIDS_AT_ONCE === 0) yield
    }
    for (let first = 0; first < walls.length; first += SOLIDS_AT_ONCE) {
      yield
      physics.addRuins(walls.slice(first, first + SOLIDS_AT_ONCE))
    }
    yield
  }

  /** Things of an earlier walk lie as they lay. They come all at once: half a pile would not stand. Returns whether there were any. */
  private layDown(items: readonly ItemSpawn[]): boolean {
    const moved = items.filter(({ id }) => this.left.has(id) && !this.physics.items.has(id))
    for (const { id, kind, variant, scale } of moved) this.physics.addLying({ id, kind, variant, scale }, this.left.get(id)!)
    for (const { id } of items) this.left.delete(id)
    return moved.length > 0
  }

  /** What nobody has touched yet falls onto the ground from a small height. */
  private drop({ id, kind, variant, scale, x, z, yaw }: ItemSpawn): void {
    this.physics.addItem({ id, kind, variant, scale }, vec3(x, terrainHeight(x, z) + 0.16 * scale + 0.06, z), quatFromYaw(yaw))
  }
}
