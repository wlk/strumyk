import { clamp, ease } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { Sole } from '../../player/soles'
import { TOO_STEEP } from '../../world/litter'
import { layLeaf, yawOf } from '../litter/leafTile'
import { BOOT_SOLE, Sweep } from '../litter/sweep'
import { chooseManner, createPosture, postureAt, slideOf, type Manner } from './manners'

/** What leaves meet when they come down. */
export interface Below {
  /** Height of the ground, with the leaves that lie there already. */
  bedAt(x: number, z: number): number
  /** Top of a stone or a trunk that is less than `reach` metres below, or null. */
  solidBelow(x: number, y: number, z: number, reach: number): number | null
  /** Open water, or null where it is dry or frozen. */
  surfaceAt(x: number, z: number): number | null
  velocityAt(x: number, z: number): { readonly x: number; readonly z: number }
}

/** Metres per second, and wetness and snow as in `EnvironmentState`. */
export interface Air { readonly windX: number; readonly windZ: number; readonly wetness: number; readonly snowCover: number }

const G = 9.81
/** A leaf that a boot throws up would sink this fast on its edge, m/s. */
const EDGE = 4.6
/** How fast it takes up the speed of the wind, per second, and the height above which it gets all of it, metres. */
const WIND = { takes: 2.2, full: 2 } as const
/** Water makes leaves heavier and limp. */
const WET = { sinks: 0.35, limp: 0.4 } as const
/** It turns this fast into the posture of its fall, and into its bed, per second. The second takes so many seconds. */
const TURNS = { flying: 16, bedding: 13, seconds: 0.5 } as const
/** Leaves come to rest tipped by this much, radians, and this high above what lies there, metres. */
const REST = { tip: 0.3, lift: [0.004, 0.012] } as const
/** The slope of the bed is measured across this much ground, metres, and no leaf lies steeper. */
const SLOPE = { across: 0.2, most: 0.7 } as const
/** Along a wall that is too steep to hold it a leaf slides down, and so fast away from it, m/s. */
const SLIDES = 0.5
/** Stones and trunks are looked for up to this height above the ground, this often, seconds, and this far down, metres. */
const SOLID = { below: 2.6, every: 0.1, reach: 0.5 } as const
/** Leaves at rest look only in every so many pictures whether their bed is still there: they are the most. */
const LOOKS = 5
/** A leaf whose bed has gone down by more than this at once falls again, metres. */
const DROP = 0.03
/** Leaves on the water: how fast they follow it, for how many seconds, and how fast and how deep they sink then, m/s and metres. */
const AFLOAT = { follows: 5, seconds: [25, 60], sinks: 0.03, lost: 0.2, above: 0.004 } as const
/** Seconds after which most of the fresh colour is gone. */
const BROWNS = 45
/** So much more snow than when it came down covers a leaf. */
const COVERS = [0.05, 0.3] as const
/** A boot moves leaves up to this height above its sole, metres, and also those that lie this much lower. */
const BOOT = { top: 0.28, slack: 0.02 } as const

/** Kind of leaf in the picture of all kinds, curl, tone, and size in metres. */
export interface LeafLook { readonly kind: number; readonly curl: number; readonly tone: number; readonly size: number }
const PLAIN: LeafLook = { kind: 0, curl: 0.2, tone: 0.5, size: 0.08 }

type Stage = 'falling' | 'lying' | 'afloat'
/** The slope on which a leaf lies, rise per run. */
interface Bed { readonly riseX: number; readonly riseZ: number }
const FLAT: Bed = { riseX: 0, riseZ: 0 }
interface Leaf {
  readonly manner: Manner
  stage: Stage
  /** Seconds since this stage began, and all of them. */
  age: number
  total: number
  /** The line along which it falls: its swings go around it. */
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  /** Where its tip pointed when this stage began, and by how much it was turned over then: not at all or by half a turn. */
  yaw: number
  over: number
  bed: Bed
  /** The stone or trunk below it, or -Infinity. */
  solid: number
  isOnSolid: boolean
  /** How far above its bed it lies, metres, the snow that hides it, and how long it floats, seconds. */
  readonly lift: number
  covered: number
  readonly floats: number
}

/** One leaf, for tests. */
export interface LeafNow { readonly x: number; readonly y: number; readonly z: number; /** 1 flat with the upper side up, -1 upside down. */ readonly upright: number; readonly freshness: number; readonly stage: Stage }

/**
 * Leaves on their way down from the trees, and those that have just come down. Each one falls in a manner of its own, comes
 * to rest on leaves, stones or water, and lies there until its room is needed. Everything is changed in place: the
 * graphics card reads the buffers as they are.
 */
export class FallingLeaves {
  /** Four numbers for each leaf: its middle, and how fresh its colour is, 0..1. */
  readonly spots: Float32Array
  /** Its rotation. */
  readonly turns: Float32Array
  /** Kind, curl, tone, size. */
  readonly looks: Float32Array
  private readonly leaves: Leaf[] = []
  private pictures = 0
  private readonly posture = createPosture()
  private readonly aim = new Float32Array(4)
  private readonly sweep = new Sweep()

  /** `onWater` hears where leaves touch the water. */
  constructor(readonly most: number, private readonly below: Below, private readonly random: Random, private readonly onWater: (x: number, z: number) => void = () => {}) {
    this.spots = new Float32Array(most * 4)
    this.turns = new Float32Array(most * 4)
    this.looks = new Float32Array(most * 4)
  }

  get count(): number { return this.leaves.length }
  get inAir(): number { return this.countOf('falling') }
  get lying(): number { return this.countOf('lying') }
  get afloat(): number { return this.countOf('afloat') }
  private countOf(stage: Stage): number { return this.leaves.reduce((sum, leaf) => sum + (leaf.stage === stage ? 1 : 0), 0) }

  /** A leaf lets go of its twig. Does nothing if there is no room. */
  letGo(x: number, y: number, z: number, { kind, curl, tone, size }: LeafLook = PLAIN): void {
    if (this.count === this.most) return
    const { random } = this
    const n = this.count
    const yaw = random() * Math.PI * 2
    this.leaves.push({
      manner: chooseManner(random), stage: 'falling', age: 0, total: 0, x, y, z, vx: 0, vy: 0, vz: 0, yaw, over: 0, bed: FLAT, solid: -Infinity, isOnSolid: false,
      lift: between(random, ...REST.lift), covered: Infinity, floats: between(random, ...AFLOAT.seconds),
    })
    this.spots.set([x, y, z, 1], n * 4)
    this.looks.set([kind, curl, tone, size], n * 4)
    // It hangs from its stem, more or less.
    layLeaf(this.turns, n * 4, 0, 0, yaw, between(random, 0.4, 1.2), between(random, -0.4, 0.4))
  }

  /** Takes away the leaf that is missed least: one that lies there for long, and far from this place. False if none lies anywhere. */
  makeRoom(x: number, z: number): boolean {
    let [worst, most] = [-1, -1]
    this.leaves.forEach((leaf, n) => {
      const missed = leaf.stage === 'lying' ? leaf.age * Math.hypot(leaf.x - x, leaf.z - z) : -1
      if (missed > most) [worst, most] = [n, missed]
    })
    if (worst < 0) return false
    this.remove(worst)
    return true
  }

  /** Forgets all leaves that are further away than this. */
  forgetBeyond(x: number, z: number, reach: number): void {
    for (let n = this.count - 1; n >= 0; n--) if (Math.hypot(this.leaves[n]!.x - x, this.leaves[n]!.z - z) > reach) this.remove(n)
  }

  private remove(n: number): void {
    const last = this.leaves.pop()!
    if (n === this.count) return
    this.leaves[n] = last
    for (const buffer of [this.spots, this.turns, this.looks]) buffer.copyWithin(n * 4, this.count * 4, this.count * 4 + 4)
  }

  step(dt: number, air: Air): void {
    this.pictures++
    for (let n = this.count - 1; n >= 0; n--) {
      const leaf = this.leaves[n]!
      leaf.age += dt
      leaf.total += dt
      if (leaf.stage === 'falling') this.fall(leaf, n, dt, air)
      else if (leaf.stage === 'afloat') this.float(leaf, n, dt)
      else if (air.snowCover > leaf.covered) this.remove(n)
      else this.lie(leaf, n, dt)
    }
  }

  private fall(leaf: Leaf, n: number, dt: number, { windX, windZ, wetness, snowCover }: Air): void {
    const { below, posture, spots } = this
    const { manner } = leaf
    const height = spots[n * 4 + 1]! - below.bedAt(leaf.x, leaf.z)
    const sink = manner.sink * (1 + WET.sinks * wetness)
    // Up against gravity, down until the air carries it.
    leaf.vy += leaf.vy > 0 ? -(G + (leaf.vy * G) / EDGE) * dt : (-sink - leaf.vy) * ease(G / sink, dt)
    const [takes, share, slide] = [ease(WIND.takes, dt), clamp(height / WIND.full, 0, 1), slideOf(manner)]
    leaf.vx += (windX * share + Math.cos(manner.heading) * slide - leaf.vx) * takes
    leaf.vz += (windZ * share + Math.sin(manner.heading) * slide - leaf.vz) * takes
    leaf.x += leaf.vx * dt
    leaf.y += leaf.vy * dt
    leaf.z += leaf.vz * dt
    postureAt(manner, leaf.age, leaf.yaw, WET.limp * wetness, posture)
    layLeaf(this.aim, 0, posture.riseX, posture.riseZ, posture.yaw, posture.tipX, posture.tipZ + leaf.over)
    this.turn(n, this.aim, ease(TURNS.flying, dt))
    const [x, y, z] = [leaf.x + posture.x, leaf.y + posture.y, leaf.z + posture.z]
    const bed = below.bedAt(x, z)
    const surface = below.surfaceAt(x, z)
    const level = Math.max(bed, surface ?? -Infinity)
    const isDue = height < SOLID.below && Math.floor(leaf.total / SOLID.every) !== Math.floor((leaf.total - dt) / SOLID.every)
    // Before it lands on a stone it looks once more: it may have swung past the edge since.
    if (isDue || (leaf.solid > level && y <= leaf.solid)) {
      // From where it was before: now it may already be a little below the top.
      leaf.solid = below.solidBelow(x, Math.max(y, spots[n * 4 + 1]!), z, SOLID.reach) ?? -Infinity
    }
    leaf.isOnSolid = leaf.solid > level
    if (y <= bed && !leaf.isOnSolid && level === bed && this.slideDown(leaf, n, dt)) return
    const lowest = Math.max(level, leaf.solid)
    this.place(n, x, Math.max(y, lowest), z)
    if (y > lowest || leaf.vy > 0) return
    if (!leaf.isOnSolid && surface !== null && surface > bed) this.touchWater(leaf, n)
    else this.touchDown(leaf, n, snowCover)
  }

  /** Along a wall it goes on from where it was: the swing that brought it there would carry it up. False where the ground can hold it. */
  private slideDown(leaf: Leaf, n: number, dt: number): boolean {
    const { spots, below, posture } = this
    const [x, y, z] = [spots[n * 4]!, spots[n * 4 + 1]!, spots[n * 4 + 2]!]
    const half = SLOPE.across / 2
    const riseX = (below.bedAt(x + half, z) - below.bedAt(x - half, z)) / SLOPE.across
    const riseZ = (below.bedAt(x, z + half) - below.bedAt(x, z - half)) / SLOPE.across
    const rise = Math.hypot(riseX, riseZ)
    if (rise < TOO_STEEP) return false
    leaf.vx = (-riseX / rise) * SLIDES
    leaf.vz = (-riseZ / rise) * SLIDES
    const [nextX, nextZ] = [x + leaf.vx * dt, z + leaf.vz * dt]
    const nextY = Math.max(y + leaf.vy * dt, below.bedAt(nextX, nextZ))
    leaf.x = nextX - posture.x
    leaf.y = nextY - posture.y
    leaf.z = nextZ - posture.z
    this.place(n, nextX, nextY, nextZ)
    return true
  }

  private place(n: number, x: number, y: number, z: number): void {
    this.spots[n * 4] = x
    this.spots[n * 4 + 1] = y
    this.spots[n * 4 + 2] = z
  }

  /** A new stage begins where the leaf is seen, and as it is turned now. */
  private stay(leaf: Leaf, n: number, stage: Stage): void {
    leaf.x = this.spots[n * 4]!
    leaf.y = this.spots[n * 4 + 1]!
    leaf.z = this.spots[n * 4 + 2]!
    leaf.yaw = yawOf(this.turns, n * 4)
    leaf.over = this.isUpright(n) ? 0 : Math.PI
    leaf.stage = stage
    leaf.age = 0
  }

  private touchDown(leaf: Leaf, n: number, snowCover: number): void {
    this.stay(leaf, n, 'lying')
    leaf.covered = snowCover + between(this.random, ...COVERS)
    leaf.bed = leaf.isOnSolid ? FLAT : { riseX: this.slopeAt(leaf, SLOPE.across, 0), riseZ: this.slopeAt(leaf, 0, SLOPE.across) }
  }

  private slopeAt({ x, z }: Leaf, dx: number, dz: number): number {
    return clamp((this.below.bedAt(x + dx, z + dz) - this.below.bedAt(x, z)) / SLOPE.across, -SLOPE.most, SLOPE.most)
  }

  private isUpright(n: number): boolean { return this.turns[n * 4]! ** 2 + this.turns[n * 4 + 2]! ** 2 < 0.5 }

  private lie(leaf: Leaf, n: number, dt: number): void {
    const { spots } = this
    spots[n * 4 + 3]! *= Math.exp(-dt / BROWNS)
    if (leaf.age < TURNS.seconds) {
      const [tipX, tipZ] = [this.looks[n * 4 + 1]! * REST.tip, (this.looks[n * 4 + 2]! * 2 - 1) * REST.tip]
      layLeaf(this.aim, 0, leaf.bed.riseX, leaf.bed.riseZ, leaf.yaw, tipX, tipZ + leaf.over)
      this.turn(n, this.aim, ease(TURNS.bedding, dt))
    } else if ((this.pictures + n) % LOOKS !== 0) return
    const surface = this.below.surfaceAt(leaf.x, leaf.z)
    const bed = leaf.isOnSolid ? leaf.solid : this.below.bedAt(leaf.x, leaf.z) + leaf.lift
    if (surface !== null && surface > bed) return this.touchWater(leaf, n)
    if (leaf.isOnSolid) return
    if (spots[n * 4 + 1]! > bed + DROP) return this.launch(leaf, n, 0, 0, 0)
    spots[n * 4 + 1] = bed
  }

  /** It is in the air again, with this speed, m/s. */
  private launch(leaf: Leaf, n: number, x: number, y: number, z: number): void {
    this.stay(leaf, n, 'falling')
    leaf.vx = x
    leaf.vy = y
    leaf.vz = z
    leaf.solid = -Infinity
    leaf.isOnSolid = false
  }

  private touchWater(leaf: Leaf, n: number): void {
    this.stay(leaf, n, 'afloat')
    leaf.vx = leaf.vz = 0
    this.onWater(leaf.x, leaf.z)
  }

  private float(leaf: Leaf, n: number, dt: number): void {
    const { below } = this
    const surface = below.surfaceAt(leaf.x, leaf.z)
    // The stream has carried it ashore, or the water has gone.
    if (surface === null) return this.launch(leaf, n, 0, 0, 0)
    const sunk = Math.max(0, leaf.age - leaf.floats) * AFLOAT.sinks
    if (sunk > AFLOAT.lost) return this.remove(n)
    const flow = below.velocityAt(leaf.x, leaf.z)
    const part = ease(AFLOAT.follows, dt)
    leaf.vx += (flow.x - leaf.vx) * part
    leaf.vz += (flow.z - leaf.vz) * part
    leaf.x += leaf.vx * dt
    leaf.z += leaf.vz * dt
    this.place(n, leaf.x, surface + AFLOAT.above - sunk, leaf.z)
    layLeaf(this.aim, 0, 0, 0, leaf.yaw, 0, leaf.over)
    this.turn(n, this.aim, part)
  }

  /** Part of the way into another rotation, the short way round. */
  private turn(n: number, to: Float32Array, part: number): void {
    const { turns } = this
    const q = n * 4
    let dot = 0
    for (let a = 0; a < 4; a++) dot += turns[q + a]! * to[a]!
    let sum = 0
    for (let a = 0; a < 4; a++) {
      const mixed = turns[q + a]! + ((dot < 0 ? -to[a]! : to[a]!) - turns[q + a]!) * part
      turns[q + a] = mixed
      sum += mixed * mixed
    }
    for (let a = 0; a < 4; a++) turns[q + a]! /= Math.sqrt(sum)
  }

  /** A boot went from one place to the other: it throws up leaves in its way, as it does with those that lay there before. */
  stir(from: Sole, to: Sole, dt: number, wetness: number): void {
    const { sweep, spots } = this
    sweep.begin(from, to, dt, BOOT_SOLE)
    if (!sweep.pushes) return
    const { x0, x1, z0, z1 } = sweep.box
    this.leaves.forEach((leaf, n) => {
      if (leaf.stage === 'falling' || leaf.x < x0 || leaf.x > x1 || leaf.z < z0 || leaf.z > z1 || !sweep.meets(leaf.x, leaf.z)) return
      const above = spots[n * 4 + 1]! - sweep.bottom
      if (above < -BOOT.slack || above > BOOT.top || (sweep.isBelow && sweep.treads)) return
      sweep.push(this.looks[n * 4 + 2]!, wetness)
      this.launch(leaf, n, sweep.x, sweep.y, sweep.z)
    })
  }

  /** For tests: all leaves as they are now. */
  all(): readonly LeafNow[] {
    return this.leaves.map(({ stage }, n) => {
      const [x, y, z, freshness] = this.spots.subarray(n * 4, n * 4 + 4)
      const [a, , c] = this.turns.subarray(n * 4, n * 4 + 4)
      return { x: x!, y: y!, z: z!, freshness: freshness!, upright: 1 - 2 * (a! * a! + c! * c!), stage }
    })
  }
}
