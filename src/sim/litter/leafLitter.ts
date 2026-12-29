import type { EnvironmentState } from '../../config/environment'
import { distance } from '../../core/math'
import { createRandom } from '../../core/random'
import type { Sole } from '../../player/soles'
import type { Area } from '../../world/ground'
import { LeafFlights, loseLeaf, type Forest } from './leafFlights'
import { fillTile, heightPerLeaf, layLeaf, LEAF, LeafTile, mostLeaves, TILE, yawOf, type LeafPlan, type LitterPlace } from './leafTile'
import { DUG, SNOWED_IN } from './looseDepth'
import { soakTile } from './soakedLeaves'
import { BOOT_SOLE, JUMP, Sweep, type Print } from './sweep'

export type { LeafPlan, LitterPlace } from './leafTile'
export type LitterWeather = Pick<EnvironmentState, 'wetness' | 'wind' | 'snowCover' | 'fallenLeaves'>
/** One leaf, for tests. */
export interface LooseLeaf { readonly x: number; readonly y: number; readonly z: number; /** Above the ground. */ readonly lift: number; readonly isResting: boolean }

/** Longest part of a picture that is reckoned at once, seconds. */
const LONGEST = 1 / 60
/**
 * The boot and the shin above it push leaves up to this height, metres. A leaf this much below the sole is not touched, and
 * a boot this far above the pile touches none.
 */
const BOOT = { top: 0.28, slack: 0.003, clear: 0.1 } as const
/** Under a sole leaves lie flat, this high above the ground, metres, and hardly tipped, radians. */
const TRODDEN = { least: 0.003, more: 0.008, tip: 0.07 } as const
/** Leaves that fall onto a boot slide off it, m/s, unless they are nearly down, metres. */
const SHED = { speed: 0.55, down: 0.03 } as const
/** Leaves that lay below others are dark. This much light reaches them where a boot has taken those away. */
const UNCOVERED = 0.62
/** Most leaves in the air at once, for each leaf on a square metre of deep litter. */
const AIRBORNE = 3.5
/** Leaves come and go with the season in steps of this share of them, because every time all heaps are counted anew. */
const SEASON_STEP = 0.01
/** Tiles are looked for again after this way, and given up this far out of reach, metres. */
const FOLLOW = { every: 0.3, beyond: 1 } as const
/** After a way like this in one picture somebody has arrived, and everything is made at once, metres. */
const ARRIVAL = 4
/** So many tiles that somebody walked through stay as they are when they are out of reach. */
const REMEMBERED = 120
/** Every square is looked at again after so many seconds: rain fills hollows, and the stream comes up. */
const SOAKING = 1
const SEED = 8861

const keyOf = (i: number, k: number): number => i * 1000 + k
interface Square { readonly i: number; readonly k: number; readonly away: number }

/**
 * The loose leaves around the player, each one a thing of its own. Boots press them flat, push them aside and throw them
 * up. Everything is changed in place: these are particle buffers that the graphics card reads as they are.
 */
export class LeafLitter implements Forest {
  /** The squares with leaves in reach. */
  readonly tiles: LeafTile[] = []
  /** Share of the leaves that is there in this season. */
  share = 1
  /** Grows with every square that comes into reach. */
  arrivals = 0

  private readonly places = new Map<number, LeafTile>()
  /** Out of reach, but no longer as they were made. The oldest first. */
  private readonly left = new Map<number, LeafTile>()
  private readonly unused: LeafTile[] = []
  /** Squares in reach that are still empty, the nearest last. */
  private missing: Square[] = []
  /** Which square water is looked for in next. A part of one counts, too. */
  private soaking = 0
  private centre: { readonly x: number; readonly z: number } | null = null
  private readonly flights: LeafFlights
  private readonly perLeaf: number
  private readonly sweep = new Sweep()
  /** Whether what happens now has to be remembered. What only lies there does the same to new leaves. */
  private isChange = false
  private last: readonly Sole[] = []
  private readonly forget: () => void

  constructor(private readonly place: LitterPlace, readonly plan: LeafPlan) {
    this.perLeaf = heightPerLeaf(plan)
    this.flights = new LeafFlights(Math.ceil(plan.perMetre * AIRBORNE), this, createRandom(SEED))
    this.forget = place.ground.onChange((area) => this.groundChanged(area))
  }

  /** Leaves that move at the moment, in the air or on the water. */
  get flying(): number { return this.flights.count }
  get tileCount(): number { return this.tiles.length }
  /** Whether a tile is in reach, and not only remembered. */
  holds(tile: LeafTile): boolean { return this.places.get(keyOf(tile.i, tile.k)) === tile }

  dispose(): void { this.forget() }

  /** Call once per picture with the place of the player. */
  follow(x: number, z: number): void {
    const way = this.centre ? Math.hypot(x - this.centre.x, z - this.centre.z) : Infinity
    if (way > FOLLOW.every) {
      this.centre = { x, z }
      this.giveUp(x, z)
      this.look(x, z)
    }
    do this.make()
    while (way > ARRIVAL && this.missing.length > 0)
  }

  private giveUp(x: number, z: number): void {
    for (let n = this.tiles.length - 1; n >= 0; n--) {
      const tile = this.tiles[n]!
      if (tile.spread > TILE) tile.tighten()
      if (tile.outside(x, z) <= this.plan.reach + FOLLOW.beyond + tile.spread) continue
      this.flights.dropAll(tile)
      this.tiles.splice(n, 1)
      const key = keyOf(tile.i, tile.k)
      this.places.delete(key)
      // Its leaves in other squares are gone with it.
      if (tile.spread > 0) this.count(tile, -1)
      if (tile.touched) this.left.set(key, tile)
      else this.unused.push(tile)
    }
    for (const [key, tile] of this.left) {
      if (this.left.size <= REMEMBERED) break
      this.left.delete(key)
      this.unused.push(tile)
    }
  }

  private look(x: number, z: number): void {
    const { reach } = this.plan
    const found: Square[] = []
    for (let i = Math.floor((x - reach) / TILE); i * TILE < x + reach; i++) {
      for (let k = Math.floor((z - reach) / TILE); k * TILE < z + reach; k++) {
        const away = Math.hypot(Math.max(i * TILE - x, x - (i + 1) * TILE, 0), Math.max(k * TILE - z, z - (k + 1) * TILE, 0))
        if (away < reach && !this.places.has(keyOf(i, k))) found.push({ i, k, away })
      }
    }
    this.missing = found.sort((a, b) => b.away - a.away)
  }

  private make(): void {
    const square = this.missing.pop()
    if (!square) return
    const { i, k } = square
    const key = keyOf(i, k)
    const known = this.left.get(key)
    const tile = known ?? this.unused.pop() ?? new LeafTile(mostLeaves(this.plan))
    if (known) this.left.delete(key)
    else fillTile(tile, i, k, this.place, this.plan)
    tile.piles.fill(0)
    this.places.set(key, tile)
    this.count(tile, 1)
    for (const other of this.tiles) if (other.spread > 0) this.count(other, 1, tile)
    this.tiles.push(tile)
    this.arrivals++
  }

  /** Puts the leaves of a square on the heaps where they lie now, or takes them away again. With `within` only those that lie there. */
  private count(tile: LeafTile, change: 1 | -1, within: LeafTile | null = null): void {
    const { spots, states } = tile
    for (let n = 0, count = tile.present(this.share); n < count; n++) {
      if (states[n] !== LEAF.loose) continue
      const [x, z] = [spots[n * 4]!, spots[n * 4 + 2]!]
      if (!within || this.tileAt(x, z) === within) this.pile(x, z, change)
    }
  }

  /** With another season leaves appear or are gone, the highest of each pile first. */
  private changeShare(share: number): void {
    if (Math.abs(share - this.share) < SEASON_STEP) return
    this.share = share
    for (const tile of this.tiles) tile.piles.fill(0)
    for (const tile of this.tiles) this.count(tile, 1)
    this.flights.countAgain()
  }

  /** Moves the leaves on by one picture. `soles` are the boots as they are drawn, always in the same order. */
  update(dt: number, soles: readonly Sole[], weather: LitterWeather): void {
    if (dt <= 0) return
    this.changeShare(weather.fallenLeaves)
    this.soak(dt)
    soles.forEach((sole, n) => {
      const before = this.last[n]
      if (before) this.move(before, sole, BOOT_SOLE, dt, weather)
      else this.lay(sole, BOOT_SOLE, weather)
    })
    this.last = soles
    const parts = Math.ceil(dt / LONGEST - 1e-6)
    for (let part = 0; part < parts && this.flights.count > 0; part++) this.flights.step(dt / parts, weather)
  }

  /** A few squares in every picture: water comes up slowly. */
  private soak(dt: number): void {
    const { tiles, flights } = this
    const to = this.soaking + (tiles.length * Math.min(dt, SOAKING)) / SOAKING
    for (let n = Math.ceil(this.soaking); n < to; n++) soakTile(tiles[n % tiles.length]!, this, flights)
    this.soaking = tiles.length > 0 ? to % tiles.length : 0
  }

  /** A boot, or a thing of another size, went through the leaves from one place to another. */
  move(from: Sole, to: Sole, print: Print, dt: number, weather: LitterWeather): void {
    if (distance(to, from) > JUMP) return this.lay(to, print, weather)
    const isStill = from.x === to.x && from.y === to.y && from.z === to.z && from.yaw === to.yaw
    this.isChange = true
    if (!isStill || this.flights.isAnyInAir) this.push(from, to, print, dt, weather)
  }

  /** It is there without having come from anywhere: it presses leaves flat, and moves none. */
  lay(at: Sole, print: Print, weather: LitterWeather): void {
    this.isChange = false
    this.push(at, at, print, LONGEST, weather)
  }

  private push(from: Sole, to: Sole, print: Print, dt: number, { snowCover, wetness }: LitterWeather): void {
    if (snowCover > SNOWED_IN) return
    if (Math.min(from.y, to.y) > Math.max(this.topAt(from), this.topAt(to)) + BOOT.clear && !this.flights.isAnyInAir) return
    const { sweep } = this
    sweep.begin(from, to, dt, print)
    const { x0, x1, z0, z1 } = sweep.box
    for (const tile of this.tiles) {
      const { i, k, spread, spots, states } = tile
      if (i * TILE - spread > x1 || (i + 1) * TILE + spread < x0 || k * TILE - spread > z1 || (k + 1) * TILE + spread < z0) continue
      for (let n = 0, count = tile.present(this.share); n < count; n++) {
        const [x, z] = [spots[n * 4]!, spots[n * 4 + 2]!]
        if (x > x0 && x < x1 && z > z0 && z < z1 && states[n] !== LEAF.gone && sweep.meets(x, z)) this.meet(tile, n, wetness)
      }
    }
  }

  /** The top of the pile below a boot, or the water, on which leaves float. */
  private topAt({ x, z }: Sole): number { return Math.max(this.floorAt(x, z) + this.loftAt(x, z), this.surfaceAt(x, z) ?? -Infinity) }

  /** A boot has reached a leaf. */
  private meet(tile: LeafTile, n: number, wetness: number): void {
    const { sweep } = this
    const { spots, states, looks } = tile
    const above = spots[n * 4 + 1]! - sweep.bottom
    if (above > BOOT.top) return
    if (above < -BOOT.slack) {
      // What lay on it is gone now.
      if (sweep.pushes && above > -BOOT.clear && spots[n * 4 + 3]! < UNCOVERED) {
        spots[n * 4 + 3] = UNCOVERED
        tile.moved++
      }
      return
    }
    const isMoving = states[n] === LEAF.moving
    if (sweep.isBelow && sweep.treads) {
      if (!isMoving || (above < SHED.down && this.isCaught(tile, n))) return this.press(tile, n)
      sweep.shed(SHED.speed)
      return this.flights.push(tile, n, sweep.x, sweep.y, sweep.z)
    }
    if (!sweep.pushes) return
    sweep.push(looks[n * 4 + 3]!, wetness)
    if (isMoving) return this.flights.push(tile, n, sweep.x, sweep.y, sweep.z)
    this.flights.launch(tile, n, sweep.x, sweep.y, sweep.z)
  }

  /** Whether the boot is so low that a moving leaf below it has no way out. On the water it always has one. */
  private isCaught(tile: LeafTile, n: number): boolean {
    const [x, z] = [tile.spots[n * 4]!, tile.spots[n * 4 + 2]!]
    return !this.flights.floats(tile, n) && this.sweep.bottom < this.floorAt(x, z) + this.loftAt(x, z) + SHED.down
  }

  /** Flat on the ground below the sole. */
  private press(tile: LeafTile, n: number): void {
    const { spots, states, lifts, turns, ranks } = tile
    const [x, z] = [spots[n * 4]!, spots[n * 4 + 2]!]
    const floor = this.floorAt(x, z)
    const lift = Math.max(0, this.sweep.bottom - floor) + TRODDEN.least + TRODDEN.more * ranks[n]!
    if (states[n] === LEAF.moving) this.flights.stop(tile, n)
    if (states[n] === LEAF.loose) this.pile(x, z, -1)
    if (states[n] === LEAF.flat && lift >= lifts[n]!) return
    if (states[n] !== LEAF.flat) {
      layLeaf(turns, n * 4, 0, 0, yawOf(turns, n * 4), (ranks[n]! * 2 - 1) * TRODDEN.tip, (tile.looks[n * 4 + 3]! * 2 - 1) * TRODDEN.tip)
      states[n] = LEAF.flat
    }
    lifts[n] = Math.min(lift, lifts[n]!)
    spots[n * 4 + 1] = floor + lifts[n]!
    tile.touched ||= this.isChange
    tile.moved++
  }

  pile(x: number, z: number, change: 1 | -1): void {
    const tile = this.tileAt(x, z)
    if (!tile) return
    const cell = tile.cellAt(x, z)
    tile.piles[cell] = Math.max(0, tile.piles[cell]! + change)
  }

  private tileAt(x: number, z: number): LeafTile | undefined { return this.places.get(keyOf(Math.floor(x / TILE), Math.floor(z / TILE))) }

  floorAt(x: number, z: number): number { return this.place.ground.nearHeight(x, z) }
  surfaceAt(x: number, z: number): number | null { return this.place.water.surfaceAt(x, z) }
  velocityAt(x: number, z: number): { readonly x: number; readonly z: number } { return this.place.water.velocityAt(x, z) }
  loftAt(x: number, z: number): number {
    const tile = this.tileAt(x, z)
    return tile ? tile.piles[tile.cellAt(x, z)]! * this.perLeaf : 0
  }

  /** Leaves follow the ground a little; where it is dug away or heaped up they are gone. */
  private groundChanged({ i0, i1, k0, k1 }: Area): void {
    const { minX, minZ, cell } = this.place.ground
    const [x0, x1, z0, z1] = [minX + i0 * cell, minX + (i1 + 1) * cell, minZ + k0 * cell, minZ + (k1 + 1) * cell]
    for (const tile of [...this.tiles, ...this.left.values()]) {
      const { i, k, spread, spots, states, count } = tile
      if (i * TILE - spread > x1 || (i + 1) * TILE + spread < x0 || k * TILE - spread > z1 || (k + 1) * TILE + spread < z0) continue
      for (let n = 0; n < count; n++) {
        const [x, z] = [spots[n * 4]!, spots[n * 4 + 2]!]
        if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && states[n] !== LEAF.gone && states[n] !== LEAF.moving) this.groundMoved(tile, n)
      }
    }
  }

  private groundMoved(tile: LeafTile, n: number): void {
    const { spots, lifts, states } = tile
    const [x, z] = [spots[n * 4]!, spots[n * 4 + 2]!]
    const floor = this.floorAt(x, z)
    const change = floor + lifts[n]! - spots[n * 4 + 1]!
    if (Math.abs(change) > DUG) {
      // Leaves of a square that is out of reach are on no heap.
      if (states[n] === LEAF.loose && this.holds(tile)) this.pile(x, z, -1)
      loseLeaf(tile, n)
    } else if (change !== 0) {
      spots[n * 4 + 1] = floor + lifts[n]!
      tile.moved++
    }
  }

  /** For tests: the leaves around a place, in an order that does not change. */
  leavesNear(x: number, z: number, radius: number): readonly LooseLeaf[] {
    return this.tiles.flatMap((tile) => {
      const { spots, lifts, states } = tile
      return Array.from({ length: tile.present(this.share) }, (_, n) => n)
        .filter((n) => states[n] !== LEAF.gone && Math.hypot(spots[n * 4]! - x, spots[n * 4 + 2]! - z) < radius)
        .map((n) => ({ x: spots[n * 4]!, y: spots[n * 4 + 1]!, z: spots[n * 4 + 2]!, lift: lifts[n]!, isResting: states[n] !== LEAF.moving }))
    })
  }
}
