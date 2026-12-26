import type { AddBlockage } from './blockage'
import { length } from '../core/math'
import { solidOf, type Item } from '../physics/physicsWorld'
import type { FallenWood } from '../world/layout'
import type { Area, Ground } from '../world/ground'
import { centerZ, halfWidth, streamDistance } from '../world/stream'
import { rasterizeSolids, type Solid } from './rasterize'
import { StreamProfile } from './streamProfile'
import { WaterSim } from './waterSim'

/** Items faster than this are still tumbling or drifting and do not hold back water. */
const LODGED_SPEED = 0.12
const LODGE_SECONDS = 0.35
/** Items this far above the bed cannot touch the water. */
const RELEVANT_HEIGHT = 1.4
const REBUILD_SECONDS = 0.12
/** Sand and leaves clog the gaps of a dam: solidity creeps toward 1. */
const CLOG_SECONDS = 25
const CLOG_LIMIT = 0.93

const solidOfWood = (wood: FallenWood): Solid => ({
  kind: 'capsules', solidity: 0.92,
  segments: wood.nodes.slice(1).map((b, i) => ({ a: wood.nodes[i]!, b, radius: (wood.nodes[i]!.r + b.r) / 2 })),
})

/** Smaller changes of the flow are collected first. */
const NOTABLE_CHANGE = 0.004

interface Lodged { readonly since: number; readonly x: number; readonly y: number; readonly z: number }

/** The real stream: the solver on the real terrain, plus everything lying in it. */
/** Things up on the slopes never meet the water, not even above a dam. */
const FLOOD_REACH = 4
const nearWater = (x: number, z: number): boolean => Math.abs(streamDistance(x, z)) < halfWidth(x) + FLOOD_REACH

export class StreamWater {
  readonly sim: WaterSim
  private readonly fixed: readonly Solid[]
  private fixedCells: readonly Parameters<AddBlockage>[] | null = null
  private lodged: ReadonlyMap<number, Lodged> = new Map()
  /** What the blocked cells were worked out for; null forces a new round. */
  private signature: string | null = ''
  private untilRebuild = 0
  private readonly profile: StreamProfile
  /** The discharge that the water in the bed belongs to, m3/s. */
  private flow = 0
  private clock = 0

  constructor(private readonly ground: Ground, wood: readonly FallenWood[] = [], boulders: readonly Solid[] = []) {
    const { nx, nz, cell, minX, minZ } = ground
    // Same grid for ground and water: cell c of one is cell c of the other.
    this.sim = new WaterSim({
      nx, nz, cell, minX, minZ, bed: (x, z) => ground.cellHeight(Math.floor((x - minX) / cell) * nz + Math.floor((z - minZ) / cell)),
    })
    this.profile = new StreamProfile(this.sim)
    this.fixed = [...wood.filter((w) => w.solid).map(solidOfWood), ...boulders.filter((b) => b.kind === 'capsules' || nearWater(b.center.x, b.center.z))]
    ground.onChange((area) => this.followGround(area))
    this.rebuild([])
  }

  /** Digging lowers the bed, a heap raises it: the water finds its new way by itself. */
  private followGround({ i0, i1, k0, k1 }: Area): void {
    const { sim, ground } = this
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
      const c = i * sim.nz + k
      sim.bed[c] = ground.cellHeight(c)
    }
    this.fixedCells = null
    // Things lying there now reach a different part of the water.
    this.signature = null
  }

  /** Start with a filled channel instead of waiting minutes for water to arrive. */
  prefill(inflow: number, seconds: number): void {
    const { sim, profile } = this
    const levels = profile.levels(inflow)
    this.flow = inflow
    for (let i = 0; i < sim.nx; i++) {
      const x = sim.minX + (i + 0.5) * sim.cell
      const level = levels[i]!
      const width = profile.shore(i, x, level)
      for (let z = centerZ(x) - width; z <= centerZ(x) + width; z += sim.cell) {
        const c = sim.indexAt(x, z)
        if (c >= 0) sim.addWater(c, Math.max(0, level - sim.bed[c]!))
      }
    }
    for (let t = 0; t < seconds; t += 1 / 60) sim.step(1 / 60, inflow)
  }

  update(items: Iterable<Item>, dt: number, inflow: number): void {
    this.clock += dt
    this.followFlow(inflow)
    this.untilRebuild -= dt
    if (this.untilRebuild <= 0) {
      this.untilRebuild = REBUILD_SECONDS
      this.trackLodged(items)
    }
    this.sim.step(dt, inflow)
  }

  /** Rain, frost and the flow setting change the whole stream, not only its upper end. */
  private followFlow(inflow: number): void {
    const ratio = this.flow > 0 ? inflow / this.flow : 1
    if (Math.abs(ratio - 1) < NOTABLE_CHANGE || inflow <= 0) return
    const [before, after] = [this.profile.levels(this.flow), this.profile.levels(inflow)]
    const { sim } = this
    this.sim.scaleFlow(ratio, (i) => after[i]! - before[i]!, (i) => {
      const x = sim.minX + (i + 0.5) * sim.cell
      const width = this.profile.shore(i, x, after[i]!)
      return [sim.rowAt(centerZ(x) - width), sim.rowAt(centerZ(x) + width)]
    })
    this.flow = inflow
  }

  /** Number of items that currently hold back water. */
  get lodgedCount(): number { return this.lodged.size }

  private trackLodged(items: Iterable<Item>): void {
    const { sim } = this
    const next = new Map<number, Lodged>()
    const blocking: Item[] = []
    for (const item of items) {
      if (!item.body.isEnabled()) continue
      const p = item.body.translation()
      const cell = sim.indexAt(p.x, p.z)
      if (cell < 0 || !item.body.isDynamic() || !nearWater(p.x, p.z) || p.y - sim.bed[cell]! > RELEVANT_HEIGHT) continue
      if (!item.body.isSleeping() && length(item.body.linvel()) > LODGED_SPEED) continue
      const before = this.lodged.get(item.id)
      const moved = !before || Math.hypot(before.x - p.x, before.y - p.y, before.z - p.z) > 0.03
      const entry = moved ? { since: this.clock, x: p.x, y: p.y, z: p.z } : before
      next.set(item.id, entry)
      if (item.body.isSleeping() || this.clock - entry.since > LODGE_SECONDS) blocking.push(item)
    }
    this.lodged = next
    // Clogging advances in coarse steps, so a still dam is not rasterised over and over.
    const signature = blocking.map((item) => `${item.id}:${next.get(item.id)!.since}:${Math.floor(this.age(item.id) / 6)}`).join()
    if (signature === this.signature) return
    this.signature = signature
    this.rebuild(blocking)
  }

  private age(id: number): number {
    const entry = this.lodged.get(id)
    return entry ? Math.min(this.clock - entry.since, CLOG_SECONDS * 3) : 0
  }

  private rebuild(items: readonly Item[]): void {
    const solids = items.map((item): Solid => {
      const solid = solidOf(item)
      const clogged = CLOG_LIMIT * (1 - Math.exp(-this.age(item.id) / CLOG_SECONDS))
      return { ...solid, solidity: solid.solidity + (1 - solid.solidity) * clogged }
    })
    this.sim.setBlockage((add) => {
      for (const cell of this.rasterizeFixed()) add(...cell)
      rasterizeSolids(solids, this.sim, add)
    })
  }

  /** Logs and boulders stay where they are: their cells are worked out again only after digging. */
  private rasterizeFixed(): readonly Parameters<AddBlockage>[] {
    if (this.fixedCells) return this.fixedCells
    const cells: Parameters<AddBlockage>[] = []
    rasterizeSolids(this.fixed, this.sim, (...cell) => { cells.push(cell) })
    this.fixedCells = cells
    return cells
  }
}
