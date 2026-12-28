import type { BlockedCell, Obstacle } from './blockage'
import { length, vec3, type Vec3 } from '../core/math'
import { eachInRuns, toRuns, type Runs } from '../core/runs'
import { solidOf, type Item } from '../physics/physicsWorld'
import type { FallenWood } from '../world/layout'
import { sizeOf, turnOf, type Daub, type Lump } from '../world/daub'
import type { Area, Current, Ground } from '../world/ground'
import { BROOK_AREA, BROOK_DEPTH, brookAt, isNearBrook, SPRING } from '../world/spots/brook'
import { centerZ, halfWidth, SOURCE_X, streamDistance } from '../world/stream'
import { rasterizeSolids, type Solid } from './rasterize'
import { StreamProfile } from './streamProfile'
import { FAR, WaterSim } from './waterSim'

/** Items faster than this are still tumbling or drifting and do not hold back water. */
const LODGED_SPEED = 0.12
const LODGE_SECONDS = 0.35
/** Items this far above the bed cannot touch the water. */
const RELEVANT_HEIGHT = 1.4
const REBUILD_SECONDS = 0.12
/** Sand and leaves clog the gaps of a dam: solidity creeps toward 1. */
const CLOG_SECONDS = 25
const CLOG_LIMIT = 0.93
/** It does so in coarse steps, for all things at the same time, or the cells of all of them would be worked out over and over, seconds. */
const CLOG_STEP = 6
/** Nothing becomes tighter after so many seconds. */
const CLOGGED = CLOG_SECONDS * 3

/** How far something reaches along the stream. */
interface Reach { readonly from: number; readonly to: number }
/** A log or boulder that stays where it is. */
interface Fixture extends Reach { readonly solid: Solid }

/** Things seal a little beyond their shape, metres. */
const SEAL = 0.1

const reachOf = (solid: Solid): Reach => {
  const ends = solid.kind === 'ellipsoid'
    ? [solid.center.x - solid.radii.x - solid.radii.z, solid.center.x + solid.radii.x + solid.radii.z]
    : solid.segments.flatMap(({ a, b, radius }) => [Math.min(a.x, b.x) - radius, Math.max(a.x, b.x) + radius])
  return { from: Math.min(...ends) - SEAL, to: Math.max(...ends) + SEAL }
}
const fixtureOf = (solid: Solid): Fixture => ({ solid, ...reachOf(solid) })

const solidOfWood = (wood: FallenWood): Solid => ({
  kind: 'capsules', solidity: 0.92,
  segments: wood.nodes.slice(1).map((b, i) => ({ a: wood.nodes[i]!, b, radius: (wood.nodes[i]!.r + b.r) / 2 })),
})

/** Mud is as tight as anything in the stream gets. */
const solidOfMud = (lump: Lump): Solid => {
  const { wide, thick } = sizeOf(lump)
  return { kind: 'ellipsoid', center: lump.at, rotation: turnOf(lump), radii: vec3(wide, thick, wide), solidity: 0.98 }
}

const SOURCE_RADIUS = 0.28
/** Logs and boulders are only worked out near the player, anew after so many metres. */
const REFOCUS = 8
const FIXED_REACH = FAR.last + REFOCUS + 6
/** Water up to here has the present flow: all that moves before the next look around. */
const ADJUSTED = FAR.last + REFOCUS + 2

/**
 * Soil holds to what stands at most so many cells beside it and leaves less than this share `open` of the lowest `height`, metres.
 * A single stick is not enough.
 */
const HOLD = { cells: 2, height: 0.1, open: 0.65 } as const

/** Smaller changes of the flow are collected first. */
const NOTABLE_CHANGE = 0.004

interface Lodged { readonly since: number; readonly x: number; readonly y: number; readonly z: number }
/** Something loose that holds back water. `since` tells whether it moved, `solidity` how tight it is without sand and leaves. */
interface Lying extends Reach { readonly since: number; readonly solidity: number; readonly obstacle: Obstacle }

/** Water that stands this much higher than the ordinary stream is held back by something, metres. */
const HELD_BACK = 0.02
/** Shallower water does not tell how high the stream stands, metres. */
const SHALLOW = 0.01
/** Saved heights of the water are whole numbers of this many metres. */
export const SAVED_WATER = 0.001

/** Things up on the slopes never meet the water, not even above a dam. */
const FLOOD_REACH = 4
const nearWater = (x: number, z: number): boolean => Math.abs(streamDistance(x, z)) < halfWidth(x) + FLOOD_REACH || isNearBrook(x, z)

/** From here on a place is under the water of the brook, 0 to 1. */
const IN_BROOK = 0.9
/** Whether a stretch of ground reaches this far to both sides of x, metres. */
const AROUND_SPRING = 1
const isWithin = ({ minX, nx, cell }: Ground, x: number): boolean => x > minX + AROUND_SPRING && x < minX + nx * cell - AROUND_SPRING

/** The real stream: the solver on the real terrain, plus everything lying in it. */
export class StreamWater {
  readonly sim: WaterSim
  private readonly fixed: readonly Fixture[]
  /** What each of them blocks, worked out when the player first comes near. */
  private readonly known = new Map<Fixture, Obstacle>()
  /** Those near the player, or null after something changed there. */
  private standing: readonly Obstacle[] | null = null
  /** Mud on wood and stones, and what each lump of it near the player blocks. */
  private daub: Daub | null = null
  private muddy: ReadonlyMap<Lump, Fixture & { readonly obstacle: Obstacle }> = new Map()
  /** The same for things that lie still at the moment. */
  private lying: ReadonlyMap<number, Lying> = new Map()
  private lodged: ReadonlyMap<number, Lodged> = new Map()
  /** What the blocked cells were worked out for; null forces a new round. */
  private signature: string | null = ''
  private untilRebuild = 0
  private readonly profile: StreamProfile
  /** What the whole stream carries now, m3/s, and how high it stands with that. */
  private flow = 0
  private levels: Float32Array = new Float32Array()
  /** The same for the water that is in each column: far away it is still as the player left it. */
  private readonly flowOf: Float32Array
  private readonly levelOf: Float32Array
  /** Metres that the water stood higher than the ordinary stream in an earlier walk, for columns that are not open yet. */
  private readonly heldBack = new Map<number, number>()
  private focus: number | null = null
  private clock = 0

  constructor(private readonly ground: Ground, wood: readonly FallenWood[] = [], boulders: readonly Solid[] = []) {
    const { nx, nz, cell, minX, minZ } = ground
    // Same grid for ground and water: cell c of one is cell c of the other.
    const springs = isWithin(ground, SPRING.x) ? [SPRING] : []
    this.sim = new WaterSim({
      nx, nz, cell, minX, minZ, springs, ...(minX < SOURCE_X ? { source: { x: SOURCE_X, z: centerZ(SOURCE_X), radius: SOURCE_RADIUS } } : {}),
    })
    this.profile = new StreamProfile({ nx, minX, cell, brooks: springs })
    this.flowOf = new Float32Array(nx)
    this.levelOf = new Float32Array(nx)
    this.fixed = [...wood.filter((w) => w.solid).map(solidOfWood), ...boulders.filter((b) => b.kind === 'capsules' || nearWater(b.center.x, b.center.z))].map(fixtureOf)
    ground.onChange((area) => this.followGround(area))
  }

  /** Mud holds the water back like stones do. */
  followMud(daub: Daub): void {
    this.daub = daub
    daub.onChange((edits) => {
      if (edits.some(({ before, after }) => [before, after].some((lump) => lump && nearWater(lump.at.x, lump.at.z)))) this.signature = null
    })
  }

  /** Bring columns from..to-1 to life: bed, water as high as the stream stands there, and what lies in it. */
  open(from: number, to: number, inflow: number): void {
    const { sim, ground } = this
    ground.prepare(from, to)
    sim.openColumns(from, to, (i, k) => ground.cellHeight(i * sim.nz + k))
    if (this.flow === 0) this.setFlow(inflow)
    for (let i = from; i < Math.min(to, sim.nx); i++) {
      this.fillColumn(i, this.levels[i]! + (this.heldBack.get(i) ?? 0))
      this.heldBack.delete(i)
      this.fillBrook(i)
      this.flowOf[i] = this.flow
      this.levelOf[i] = this.levels[i]!
    }
    this.forgetCells(sim.minX + from * sim.cell, sim.minX + to * sim.cell)
  }

  /**
   * How much higher than the ordinary stream the water stands along its way, for `recall`. A pond behind a dam takes
   * minutes to fill, and its surface is level: one number per column is enough.
   */
  raised(): Runs {
    return toRuns([[0, this.sim.nx]], (i) => Math.round(this.raisedBy(i) / SAVED_WATER))
  }

  private raisedBy(i: number): number {
    if (!this.sim.isOpen(i)) return this.heldBack.get(i) ?? 0
    const by = this.surfaceOf(i) - this.levelOf[i]!
    return Number.isFinite(by) && by > HELD_BACK ? by : 0
  }

  /** Mean height of the water between the banks of a column. */
  private surfaceOf(i: number): number {
    const { nz, bed, depth, minX, cell } = this.sim
    const x = minX + (i + 0.5) * cell
    const [middle, width] = [this.sim.rowAt(centerZ(x)), Math.ceil(halfWidth(x) / cell)]
    let [sum, count] = [0, 0]
    for (let c = i * nz + middle - width; c <= i * nz + middle + width; c++) {
      if (depth[c]! < SHALLOW) continue
      sum += bed[c]! + depth[c]!
      count++
    }
    return sum / count
  }

  /**
   * Bring back an earlier walk, before the first columns are opened. Things that lay still in the water have been there
   * for long: sand and leaves have closed the gaps between them.
   */
  recall(raised: Runs, lying: Iterable<{ readonly id: number; readonly position: Vec3 }>): void {
    eachInRuns(raised, (i, height) => this.heldBack.set(i, height * SAVED_WATER))
    const resting = [...lying].filter(({ position: { x, z } }) => nearWater(x, z))
    this.lodged = new Map(resting.map(({ id, position: { x, y, z } }) => [id, { since: -CLOGGED, x, y, z }]))
  }

  private fillColumn(i: number, level: number): void {
    const { sim } = this
    const [from, to] = this.shores(i, level)
    for (let k = from; k <= to; k++) {
      const c = i * sim.nz + k
      sim.addWater(c, Math.max(0, level - sim.bed[c]!) - sim.depth[c]!)
    }
  }

  /** The side brook runs when somebody comes, it does not begin to. */
  private fillBrook(i: number): void {
    const { nz, minX, minZ, cell, depth } = this.sim
    const x = minX + (i + 0.5) * cell
    if (x < BROOK_AREA.minX || x > BROOK_AREA.maxX) return
    for (let k = 0; k < nz; k++) {
      const c = i * nz + k
      if (brookAt(x, minZ + (k + 0.5) * cell) > IN_BROOK) this.sim.addWater(c, BROOK_DEPTH - depth[c]!)
    }
  }

  /** First and last row under water when the stream stands at this level: outward from the middle up to the banks. */
  private shores(i: number, level: number): readonly [from: number, to: number] {
    const { nz, bed, minX, cell } = this.sim
    const x = minX + (i + 0.5) * cell
    const middle = this.sim.rowAt(centerZ(x))
    // The middle itself may be dry: an island, or the top of a dam.
    const width = Math.ceil(halfWidth(x) / cell)
    const isWet = (k: number): boolean => Math.abs(k - middle) <= width || bed[i * nz + k]! < level
    let [from, to] = [middle, middle]
    while (from > 0 && isWet(from - 1)) from--
    while (to < nz - 1 && isWet(to + 1)) to++
    return level === -Infinity ? [middle, middle - 1] : [from, to]
  }

  /** Let the water find its way before anybody looks. */
  settle(inflow: number, seconds: number): void {
    this.rebuild([])
    for (let t = 0; t < seconds; t += 1 / 60) this.sim.step(1 / 60, inflow)
  }

  /** Water far from the player stands still, and so does everything in it. */
  focusOn(x: number): void {
    this.sim.focusOn(x)
    if (this.focus !== null && Math.abs(x - this.focus) < REFOCUS) return
    this.focus = x
    this.standing = null
    this.signature = null
    this.adjustColumns()
  }

  /** Digging lowers the bed, a heap raises it: the water finds its new way by itself. */
  private followGround({ i0, i1, k0, k1 }: Area): void {
    const { sim, ground } = this
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
      const c = i * sim.nz + k
      sim.bed[c] = ground.cellHeight(c)
    }
    sim.stir(i0, i1)
    // Things lying there now reach a different part of the water.
    this.forgetCells(sim.minX + i0 * sim.cell, sim.minX + (i1 + 1) * sim.cell)
  }

  /** Heights count from the bed: where that changed they are worked out anew. */
  private forgetCells(from: number, to: number): void {
    const isThere = (reach: Reach): boolean => reach.from < to && reach.to > from
    for (const fixture of this.known.keys()) if (isThere(fixture)) this.known.delete(fixture)
    this.standing = null
    this.lying = new Map([...this.lying].filter(([, lying]) => !isThere(lying)))
    this.muddy = new Map([...this.muddy].filter(([, lump]) => !isThere(lump)))
    this.signature = null
  }

  update(items: Iterable<Item>, dt: number, inflow: number): void {
    this.clock += dt
    this.follow(inflow)
    this.untilRebuild -= dt
    if (this.untilRebuild <= 0) {
      this.untilRebuild = REBUILD_SECONDS
      this.trackLodged(items)
    }
    this.sim.step(dt, inflow)
  }

  /** Rain, frost and the flow setting change the whole stream, not only its upper end. */
  follow(inflow: number): void {
    if (this.flow <= 0 || inflow <= 0 || Math.abs(inflow / this.flow - 1) < NOTABLE_CHANGE) return
    this.setFlow(inflow)
    this.adjustColumns()
  }

  private setFlow(inflow: number): void {
    this.flow = inflow
    this.levels = this.profile.levels(inflow)
  }

  /** Bring the water around the player to the present flow. The rest follows when somebody comes near. */
  private adjustColumns(): void {
    const { sim, focus, flow, levels, flowOf, levelOf } = this
    const [first, last] = focus === null ? [0, sim.nx - 1] : [Math.max(0, sim.columnAt(focus - ADJUSTED)), Math.min(sim.nx - 1, sim.columnAt(focus + ADJUSTED))]
    sim.scaleFlow(first, last, (i) => {
      const [before, level] = [flowOf[i]!, levels[i]!]
      if (before === 0 || before === flow || !Number.isFinite(level)) return null
      const change = { ratio: flow / before, lift: level - levelOf[i]!, shore: this.shores(i, level) }
      flowOf[i] = flow
      levelOf[i] = level
      return change
    })
  }

  /** The water as soil feels it: far away it stands still, whatever speed it had when the player left. */
  get current(): Current {
    const { sim } = this
    const v = [0, 0]
    return {
      depth: (c) => (sim.isMoving(Math.floor(c / sim.nz)) ? sim.depth[c]! : 0),
      speed: (c) => { sim.cellVelocity(c, v); return Math.hypot(v[0]!, v[1]!) },
      holds: (c) => this.holdsSoil(c),
    }
  }

  /** Whether soil in this cell leans on something that the water does not move: stones, wood, or the bank beside it. */
  private holdsSoil(c: number): boolean {
    const { sim: { nx, nz, bed, depth, blockage }, ground } = this
    const [i, surface] = [Math.floor(c / nz), bed[c]! + depth[c]!]
    const k = c - i * nz
    for (let a = Math.max(0, i - HOLD.cells); a <= Math.min(nx - 1, i + HOLD.cells); a++) {
      for (let b = Math.max(0, k - HOLD.cells); b <= Math.min(nz - 1, k + HOLD.cells); b++) {
        const beside = a * nz + b
        if (ground.change[beside]! <= 0 && bed[beside]! > surface) return true
        const slot = blockage.slotOf[beside]!
        if (slot >= 0 && blockage.openHeight(slot, HOLD.height) < HOLD.height * HOLD.open) return true
      }
    }
    return false
  }

  /** Number of items that hold back water. */
  get lodgedCount(): number { return this.lodged.size }

  private trackLodged(items: Iterable<Item>): void {
    const { sim, focus } = this
    // What lies far away is out of sight, but still as tight as it was.
    const next = new Map([...this.lodged].filter(([, { x }]) => focus !== null && Math.abs(x - focus) > FAR.last))
    const blocking: Item[] = []
    for (const item of items) {
      if (!item.body.isEnabled()) continue
      const p = item.body.translation()
      if (focus !== null && Math.abs(p.x - focus) > FIXED_REACH) continue
      const cell = sim.indexAt(p.x, p.z)
      if (cell < 0 || item.body.isKinematic() || !nearWater(p.x, p.z) || p.y - sim.bed[cell]! > RELEVANT_HEIGHT) continue
      if (!item.body.isSleeping() && !item.body.isFixed() && length(item.body.linvel()) > LODGED_SPEED) continue
      const before = this.lodged.get(item.id)
      const moved = !before || Math.hypot(before.x - p.x, before.y - p.y, before.z - p.z) > 0.03
      const entry = moved ? { since: this.clock, x: p.x, y: p.y, z: p.z } : before
      next.set(item.id, entry)
      if (item.body.isSleeping() || item.body.isFixed() || this.clock - entry.since > LODGE_SECONDS) blocking.push(item)
    }
    this.lodged = next
    const clogs = blocking.some((item) => this.age(item.id) < CLOGGED)
    const signature = `${clogs ? Math.floor(this.clock / CLOG_STEP) : 'done'};${blocking.map((item) => `${item.id}:${next.get(item.id)!.since}`).join()}`
    if (signature === this.signature) return
    this.signature = signature
    this.rebuild(blocking)
  }

  /** For how long something has been lying there, seconds, counted in whole steps. */
  private age(id: number): number {
    const entry = this.lodged.get(id)
    if (!entry) return 0
    const steps = Math.floor(this.clock / CLOG_STEP) - Math.floor(entry.since / CLOG_STEP)
    return Math.min(steps * CLOG_STEP, CLOGGED)
  }

  private rebuild(items: readonly Item[]): void {
    this.standing ??= this.fixtures().map((fixture) => this.obstacleOf(fixture)).toArray()
    this.lying = new Map(items.map((item) => [item.id, this.lyingOf(item)]))
    this.muddy = this.mudAround()
    this.sim.place([...this.standing, ...[...this.lying.values(), ...this.muddy.values()].map(({ obstacle }) => obstacle)])
  }

  /** Lumps that reach the water around the player. One that did not change is the same obstacle as before. */
  private mudAround(): typeof this.muddy {
    const { focus, sim } = this
    const near = [...this.daub?.all ?? []].filter(({ at: { x, y, z } }) => {
      const cell = sim.indexAt(x, z)
      return cell >= 0 && (focus === null || Math.abs(x - focus) < FIXED_REACH) && nearWater(x, z) && y - sim.bed[cell]! < RELEVANT_HEIGHT
    })
    return new Map(near.map((lump) => {
      const known = this.muddy.get(lump)
      if (known) return [lump, known] as const
      const fixture = fixtureOf(solidOfMud(lump))
      return [lump, { ...fixture, obstacle: { cells: this.rasterize(fixture.solid), solidity: 1 } }] as const
    }))
  }

  /** The same object as before, unless the thing moved or became tighter. */
  private lyingOf(item: Item): Lying {
    const since = this.lodged.get(item.id)?.since ?? 0
    const before = this.lying.get(item.id)
    const now = before?.since === since ? before : this.measure(item, since)
    const clogged = CLOG_LIMIT * (1 - Math.exp(-this.age(item.id) / CLOG_SECONDS))
    const solidity = now.solidity + (1 - now.solidity) * clogged
    return solidity === now.obstacle.solidity ? now : { ...now, obstacle: { ...now.obstacle, solidity } }
  }

  private measure(item: Item, since: number): Lying {
    const solid = solidOf(item)
    return { ...reachOf(solid), since, solidity: solid.solidity, obstacle: { cells: this.rasterize({ ...solid, solidity: 1 }), solidity: 1 } }
  }

  private rasterize(solid: Solid): readonly BlockedCell[] {
    const cells: BlockedCell[] = []
    rasterizeSolids([solid], this.sim, (...cell) => { cells.push(cell) })
    return cells
  }

  private fixtures(): IteratorObject<Fixture> {
    const { focus } = this
    return this.fixed.values().filter(({ from, to }) => focus === null || (from < focus + FIXED_REACH && to > focus - FIXED_REACH))
  }

  private obstacleOf(fixture: Fixture): Obstacle {
    const known = this.known.get(fixture)
    if (known) return known
    const obstacle = { cells: this.rasterize(fixture.solid), solidity: 1 }
    this.known.set(fixture, obstacle)
    return obstacle
  }
}
