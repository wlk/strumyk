import { ease } from '../../core/math'
import { between, type Random } from '../../core/random'
import { TOO_STEEP } from '../../world/litter'
import { layLeaf, LEAF, MOVED, yawOf, type LeafTile } from './leafTile'

/** What leaves meet on their way. */
export interface Forest {
  floorAt(x: number, z: number): number
  /** How high leaves lie above the floor, metres. */
  loftAt(x: number, z: number): number
  /** The water, or null where it is dry. */
  surfaceAt(x: number, z: number): number | null
  velocityAt(x: number, z: number): { readonly x: number; readonly z: number }
  /** One leaf more or less lies at this place. */
  pile(x: number, z: number, change: 1 | -1): void
}

const G = 9.81
/**
 * A leaf flies up edge first and sinks flat. Metres per second: how fast it would sink on its edge, and flat. `drag` is
 * what it loses of its way per second; every leaf has its own, so that a kick makes a fan and not a lump. In the air it is soon
 * in full light. Off a wall it bounces with this share of its speed.
 */
const FLIGHT = { edge: 4.6, flat: [0.75, 1.5], drag: [1.4, 4.6], brightens: 18, bounces: 0.15 } as const
/** While it sinks it swings from side to side: m/s, radians per second, and how strongly that tips it. */
const SWAY = { speed: 0.5, beat: [4, 8], tips: 26 } as const
/** It rights itself like a parachute, and the air stops its spin. Per second. */
const RIGHTING = 46
const SPIN_STOPS = 3.6
/** Turns that a push gives a leaf: radians per second, and more for each m/s. */
const SPIN = { least: 2, perSpeed: 3.2 } as const
/** Water makes leaves heavier and limp: they sink faster and swing less. */
const WET = { sinks: 0.5, sways: 0.65 } as const
/**
 * The last movement, when it has touched what it will lie on: how long that takes, seconds, how fast it turns into its bed, per
 * second, and for how many seconds of its speed it slides on.
 */
const SETTLING = { seconds: 0.26, rate: 15, slides: 0.09 } as const
/** Leaves come to rest tipped by this much, radians, and this high in what lies there already. */
const REST = { tip: 0.42, height: [0.82, 1.03], least: 0.004 } as const
/** On a heap that is this much higher than the ground next to it, metres, a leaf slips down, m/s, but not for longer than this, seconds. */
const HEAP = { step: 0.1, across: 0.2, slip: 0.6, hop: 0.45, longest: 5 } as const
/** Leaves on the water: how fast they follow it, how long they float, seconds, and how fast they sink then, m/s. */
const AFLOAT = { follows: 5, seconds: [25, 60], sinks: 0.03, lost: 0.2, above: 0.004 } as const
/** Further than this from its tile a leaf is given up, metres. */
const ASTRAY = 9
/** Where leaves are that are gone. */
const NOWHERE = -1000
/** A slope is measured across this much ground, metres. */
const SLOPE = 0.07
const SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const

const STAGE = { flying: 0, settling: 1, afloat: 2 } as const
export interface Air { readonly wetness: number; readonly wind: number }

/** Takes a leaf out of the forest. */
export const loseLeaf = (tile: LeafTile, n: number): void => {
  tile.states[n] = LEAF.gone
  tile.spots[n * 4 + 1] = NOWHERE
  tile.moved++
}

/** All leaves that move at the moment. Everything is changed in place: hundreds of leaves move in every picture. */
export class LeafFlights {
  count = 0
  private readonly tiles: LeafTile[] = []
  private readonly leaves: Int32Array
  private readonly stages: Uint8Array
  private readonly ages: Float32Array
  /** Metres and radians per second. */
  private readonly speeds: Float32Array
  private readonly spins: Float32Array
  /** What makes this leaf different: how fast it sinks, its drag, its beat, and its phase, which is also the direction in which it swings. */
  private readonly manners: Float32Array
  /** How it will lie, where, and how high. On the water the last number is for how long it will float. */
  private readonly beds: Float32Array
  private readonly rests: Float32Array
  private readonly heights: Float32Array

  constructor(private readonly most: number, private readonly forest: Forest, private readonly random: Random) {
    this.leaves = new Int32Array(most)
    this.stages = new Uint8Array(most)
    this.ages = new Float32Array(most)
    this.speeds = new Float32Array(most * 3)
    this.spins = new Float32Array(most * 3)
    this.manners = new Float32Array(most * 4)
    this.beds = new Float32Array(most * 4)
    this.rests = new Float32Array(most * 2)
    this.heights = new Float32Array(most)
  }

  /** A leaf leaves its place with this speed, m/s. Returns false if too many are in the air already. */
  launch(tile: LeafTile, n: number, x: number, y: number, z: number): boolean {
    if (this.count === this.most) return false
    const f = this.count++
    const { random } = this
    if (tile.states[n] === LEAF.loose) this.forest.pile(tile.spots[n * 4]!, tile.spots[n * 4 + 2]!, -1)
    this.stages[f] = STAGE.flying
    this.tiles[f] = tile
    this.leaves[f] = n
    tile.flights[n] = f
    tile.states[n] = LEAF.moving
    if (tile.spots[n * 4 + 3]! <= MOVED) tile.spots[n * 4 + 3]! += MOVED
    tile.touched = true
    const spin = SPIN.least + SPIN.perSpeed * Math.hypot(x, y, z)
    for (let a = 0; a < 3; a++) this.spins[f * 3 + a] = between(random, -spin, spin)
    this.manners[f * 4] = between(random, ...FLIGHT.flat)
    this.manners[f * 4 + 1] = between(random, ...FLIGHT.drag)
    this.manners[f * 4 + 2] = between(random, ...SWAY.beat)
    this.manners[f * 4 + 3] = random() * Math.PI * 2
    this.throwOn(f, x, y, z)
    return true
  }

  /** A leaf that is moving anyway gets at least this speed. */
  push(tile: LeafTile, n: number, x: number, y: number, z: number): void {
    const f = tile.flights[n]!
    const [vx, vy, vz] = [this.speeds[f * 3]!, this.speeds[f * 3 + 1]!, this.speeds[f * 3 + 2]!]
    const isFaster = vx * x + vz * z >= x * x + z * z
    if (isFaster && vy >= y) return
    this.throwOn(f, isFaster ? vx : x, Math.max(vy, y), isFaster ? vz : z)
  }

  private throwOn(f: number, x: number, y: number, z: number): void {
    this.leaveRest(f)
    this.speeds[f * 3] = x
    this.speeds[f * 3 + 1] = y
    this.speeds[f * 3 + 2] = z
    this.stages[f] = STAGE.flying
    this.ages[f] = 0
  }

  floats(tile: LeafTile, n: number): boolean { return this.stages[tile.flights[n]!] === STAGE.afloat }

  /** Whether any is in the air or just coming to rest. Those on the water can stay there for a minute. */
  get isAnyInAir(): boolean {
    for (let f = 0; f < this.count; f++) if (this.stages[f] !== STAGE.afloat) return true
    return false
  }

  /** Leaves that have touched down are on the heaps already. Put them there again after somebody has counted anew. */
  countAgain(): void {
    for (let f = 0; f < this.count; f++) if (this.stages[f] === STAGE.settling) this.forest.pile(this.rests[f * 2]!, this.rests[f * 2 + 1]!, 1)
  }

  /** The leaf stops where it is. What becomes of it is up to the caller. */
  stop(tile: LeafTile, n: number): void {
    const f = tile.flights[n]!
    this.leaveRest(f)
    this.remove(f)
  }

  /** A leaf that has touched down counts as lying there, or all leaves of a kick could land on the same spot. */
  private leaveRest(f: number): void {
    if (this.stages[f] === STAGE.settling) this.forest.pile(this.rests[f * 2]!, this.rests[f * 2 + 1]!, -1)
  }

  /** Leaves of a tile that is given up lie down at once. */
  dropAll(tile: LeafTile): void {
    for (let f = this.count - 1; f >= 0; f--) {
      if (this.tiles[f] !== tile) continue
      if (this.stages[f] !== STAGE.settling) this.touchDown(f)
      this.lieDown(f)
    }
  }

  private remove(f: number): void {
    const last = --this.count
    this.tiles[f]!.flights[this.leaves[f]!] = -1
    if (f === last) { this.tiles.length = last; return }
    this.tiles[f] = this.tiles[last]!
    this.leaves[f] = this.leaves[last]!
    this.stages[f] = this.stages[last]!
    this.ages[f] = this.ages[last]!
    this.heights[f] = this.heights[last]!
    this.speeds.copyWithin(f * 3, last * 3, last * 3 + 3)
    this.spins.copyWithin(f * 3, last * 3, last * 3 + 3)
    this.manners.copyWithin(f * 4, last * 4, last * 4 + 4)
    this.beds.copyWithin(f * 4, last * 4, last * 4 + 4)
    this.rests.copyWithin(f * 2, last * 2, last * 2 + 2)
    this.tiles[f]!.flights[this.leaves[f]!] = f
    this.tiles.length = last
  }

  step(dt: number, air: Air): void {
    for (let f = this.count - 1; f >= 0; f--) {
      const stage = this.stages[f]
      this.ages[f]! += dt
      if (stage === STAGE.flying) this.fly(f, dt, air)
      else if (stage === STAGE.settling) this.settle(f, dt)
      else this.float(f, dt)
    }
  }

  private fly(f: number, dt: number, { wetness, wind }: Air): void {
    const { speeds, manners, forest } = this
    const [tile, n] = [this.tiles[f]!, this.leaves[f]!]
    const { spots, lifts } = tile
    const [s, v, m] = [n * 4, f * 3, f * 4]
    const falling = speeds[v + 1]! < 0
    const sink = falling ? manners[m]! * (1 + WET.sinks * wetness) : FLIGHT.edge
    const vy = speeds[v + 1]! - (G + (speeds[v + 1]! * G) / sink) * dt
    const hold = Math.exp(-manners[m + 1]! * dt)
    // The wind takes along what is in the air, but at the ground there is hardly any.
    const drift = falling ? wind * Math.min(1, lifts[n]! * 2) * (1 - hold) : 0
    const vx = speeds[v]! * hold + drift
    const vz = speeds[v + 2]! * hold + drift * 0.5
    const phase = manners[m + 3]!
    const beat = phase + this.ages[f]! * manners[m + 2]!
    const swing = falling ? (1 - WET.sways * wetness) : 0
    const [swayX, swayZ] = [Math.cos(phase) * swing, Math.sin(phase) * swing]
    const sway = Math.sin(beat) * SWAY.speed
    const [wayX, wayZ] = [(vx + swayX * sway) * dt, (vz + swayZ * sway) * dt]
    const [ahead, under] = [forest.floorAt(spots[s]! + wayX, spots[s + 2]! + wayZ), spots[s + 1]! - lifts[n]!]
    // Without this it would lie on a wall as high as it flew against it, or be lifted onto it.
    const isStopped = ahead > spots[s + 1]! && ahead - under > TOO_STEEP * Math.hypot(wayX, wayZ)
    const [goes, floor] = isStopped ? [0, under] : [1, ahead]
    const [x, z] = [spots[s]! + wayX * goes, spots[s + 2]! + wayZ * goes]
    const y = Math.max(floor + REST.least, spots[s + 1]! + vy * dt)
    speeds[v] = isStopped ? -vx * FLIGHT.bounces : vx
    speeds[v + 1] = vy
    speeds[v + 2] = isStopped ? -vz * FLIGHT.bounces : vz
    this.place(f, x, y, z, floor)
    this.tumble(f, dt, swayX * Math.cos(beat) * SWAY.tips, swayZ * Math.cos(beat) * SWAY.tips, falling)
    spots[s + 3]! += (MOVED + 1 - spots[s + 3]!) * Math.min(1, dt * FLIGHT.brightens)
    if (vy >= 0) return
    const surface = forest.surfaceAt(x, z)
    if (surface !== null && surface > floor) {
      if (y <= surface) this.floatFrom(f)
      return
    }
    if (y <= floor + forest.loftAt(x, z) + REST.least && !this.slips(f, x, z)) this.touchDown(f)
  }

  private place(f: number, x: number, y: number, z: number, floor: number): void {
    const [tile, n] = [this.tiles[f]!, this.leaves[f]!]
    tile.spots[n * 4] = x
    tile.spots[n * 4 + 1] = y
    tile.spots[n * 4 + 2] = z
    tile.lifts[n] = y - floor
    tile.spread = Math.max(tile.spread, tile.outside(x, z))
    tile.moved++
  }

  /** Spins on, rights itself while it sinks, and tips to the side to which it swings. */
  private tumble(f: number, dt: number, tipX: number, tipZ: number, falling: boolean): void {
    const { spins } = this
    const { turns } = this.tiles[f]!
    const [q, w] = [this.leaves[f]! * 4, f * 3]
    const [x, y, z, r] = [turns[q]!, turns[q + 1]!, turns[q + 2]!, turns[q + 3]!]
    let [a, b, c] = [spins[w]!, spins[w + 1]!, spins[w + 2]!]
    if (falling) {
      // Upside down is as good as upright.
      const side = (1 - 2 * (x * x + z * z) >= 0 ? RIGHTING : -RIGHTING) * dt
      a += -2 * (y * z + r * x) * side - tipZ * dt
      c += 2 * (x * y - r * z) * side + tipX * dt
      const stops = Math.exp(-SPIN_STOPS * dt)
      a *= stops
      b *= stops
      c *= stops
    }
    spins[w] = a
    spins[w + 1] = b
    spins[w + 2] = c
    const h = dt / 2
    const nx = x + h * (a * r + b * z - c * y)
    const ny = y + h * (b * r - a * z + c * x)
    const nz = z + h * (a * y - b * x + c * r)
    const nr = r - h * (a * x + b * y + c * z)
    const l = 1 / Math.hypot(nx, ny, nz, nr)
    turns[q] = nx * l
    turns[q + 1] = ny * l
    turns[q + 2] = nz * l
    turns[q + 3] = nr * l
  }

  /** On a wall it goes on down, and on a steep heap to the lowest side. */
  private slips(f: number, x: number, z: number): boolean {
    const { forest, speeds } = this
    const [riseX, riseZ] = [forest.floorAt(x + SLOPE, z) - forest.floorAt(x - SLOPE, z), forest.floorAt(x, z + SLOPE) - forest.floorAt(x, z - SLOPE)]
    const rise = Math.hypot(riseX, riseZ)
    if (rise > TOO_STEEP * SLOPE * 2) {
      speeds[f * 3] = (-riseX / rise) * HEAP.slip
      speeds[f * 3 + 2] = (-riseZ / rise) * HEAP.slip
      return true
    }
    const loft = forest.loftAt(x, z)
    if (loft < HEAP.step || this.ages[f]! > HEAP.longest) return false
    let [best, toX, toZ] = [loft - HEAP.step, 0, 0]
    const floor = forest.floorAt(x, z)
    for (const [dx, dz] of SIDES) {
      const there = forest.loftAt(x + dx * HEAP.across, z + dz * HEAP.across)
      // No leaves lie on a wall, but that does not make it the lowest side.
      if (there < best && forest.floorAt(x + dx * HEAP.across, z + dz * HEAP.across) - floor < TOO_STEEP * HEAP.across) [best, toX, toZ] = [there, dx, dz]
    }
    if (toX === 0 && toZ === 0) return false
    speeds[f * 3] = toX * HEAP.slip
    speeds[f * 3 + 1] = HEAP.hop
    speeds[f * 3 + 2] = toZ * HEAP.slip
    return true
  }

  /** The leaf has met what it will lie on, and slides on a little. */
  private touchDown(f: number): void {
    const { random, forest, speeds } = this
    const [tile, n] = [this.tiles[f]!, this.leaves[f]!]
    const [here, there] = [tile.spots[n * 4]!, tile.spots[n * 4 + 2]!]
    const [slideX, slideZ] = [speeds[f * 3]! * SETTLING.slides, speeds[f * 3 + 2]! * SETTLING.slides]
    const isHeld = forest.floorAt(here + slideX, there + slideZ) - forest.floorAt(here, there) > TOO_STEEP * Math.hypot(slideX, slideZ)
    const [x, z] = isHeld ? [here, there] : [here + slideX, there + slideZ]
    this.stages[f] = STAGE.settling
    this.ages[f] = 0
    this.rests[f * 2] = x
    this.rests[f * 2 + 1] = z
    this.heights[f] = forest.loftAt(x, z) * between(random, ...REST.height) + REST.least + random() * REST.least
    forest.pile(x, z, 1)
    const floor = forest.floorAt(x, z)
    this.makeBed(f, (forest.floorAt(x + SLOPE, z) - floor) / SLOPE, (forest.floorAt(x, z + SLOPE) - floor) / SLOPE, REST.tip)
  }

  /** How the leaf will lie on such a slope: with its tip where it points now, and with the side up that is up now. */
  private makeBed(f: number, riseX: number, riseZ: number, tip: number): void {
    const { turns } = this.tiles[f]!
    const q = this.leaves[f]! * 4
    const isUpright = turns[q]! ** 2 + turns[q + 2]! ** 2 < 0.5
    layLeaf(this.beds, f * 4, riseX, riseZ, yawOf(turns, q), between(this.random, -tip, tip), between(this.random, -tip, tip) + (isUpright ? 0 : Math.PI))
  }

  /** Part of the way into its bed. */
  private turnToBed(f: number, part: number): void {
    const { beds } = this
    const { turns } = this.tiles[f]!
    const [q, b] = [this.leaves[f]! * 4, f * 4]
    let dot = 0
    for (let a = 0; a < 4; a++) dot += turns[q + a]! * beds[b + a]!
    let sum = 0
    for (let a = 0; a < 4; a++) {
      const mixed = turns[q + a]! + ((dot < 0 ? -beds[b + a]! : beds[b + a]!) - turns[q + a]!) * part
      turns[q + a] = mixed
      sum += mixed * mixed
    }
    for (let a = 0; a < 4; a++) turns[q + a]! /= Math.sqrt(sum)
  }

  private settle(f: number, dt: number): void {
    const { rests, forest } = this
    const { spots } = this.tiles[f]!
    const s = this.leaves[f]! * 4
    const part = ease(SETTLING.rate, dt)
    const x = spots[s]! + (rests[f * 2]! - spots[s]!) * part
    const z = spots[s + 2]! + (rests[f * 2 + 1]! - spots[s + 2]!) * part
    const floor = forest.floorAt(x, z)
    this.place(f, x, spots[s + 1]! + (floor + this.heights[f]! - spots[s + 1]!) * part, z, floor)
    this.turnToBed(f, part)
    if (this.ages[f]! >= SETTLING.seconds) this.lieDown(f)
  }

  private lieDown(f: number): void {
    const [tile, n] = [this.tiles[f]!, this.leaves[f]!]
    const [x, z] = [this.rests[f * 2]!, this.rests[f * 2 + 1]!]
    const floor = this.forest.floorAt(x, z)
    this.turnToBed(f, 1)
    this.place(f, x, floor + this.heights[f]!, z, floor)
    tile.spots[n * 4 + 3] = MOVED + 1
    tile.states[n] = LEAF.loose
    this.remove(f)
  }

  private floatFrom(f: number): void {
    this.stages[f] = STAGE.afloat
    this.ages[f] = 0
    this.heights[f] = between(this.random, ...AFLOAT.seconds)
    this.makeBed(f, 0, 0, 0)
  }

  private float(f: number, dt: number): void {
    const { speeds, forest } = this
    const [tile, n] = [this.tiles[f]!, this.leaves[f]!]
    const { spots } = tile
    const [x, z] = [spots[n * 4]!, spots[n * 4 + 2]!]
    const surface = forest.surfaceAt(x, z)
    if (surface === null) return this.touchDown(f)
    const sunk = Math.max(0, this.ages[f]! - this.heights[f]!) * AFLOAT.sinks
    if (sunk > AFLOAT.lost || tile.outside(x, z) > ASTRAY) {
      this.remove(f)
      return loseLeaf(tile, n)
    }
    const flow = forest.velocityAt(x, z)
    const part = ease(AFLOAT.follows, dt)
    speeds[f * 3]! += (flow.x - speeds[f * 3]!) * part
    speeds[f * 3 + 2]! += (flow.z - speeds[f * 3 + 2]!) * part
    this.place(f, x + speeds[f * 3]! * dt, surface + AFLOAT.above - sunk, z + speeds[f * 3 + 2]! * dt, surface)
    this.turnToBed(f, part)
  }
}
