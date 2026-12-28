import type { EnvironmentState } from '../../config/environment'
import { ease, lerp, rotate, smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import { between, createRandom, pick } from '../../core/random'
import type { Sole } from '../../player/soles'
import type { TreePlacement } from '../../world/layout'
import { speciesIndex, SPECIES } from '../../world/treeSkeleton'
import { TREE_SHAPES, treeRotation } from '../../world/treeShapes'
import type { TreeIndex } from '../../world/woods'
import type { Booted } from '../litter/othersInLeaves'
import { JUMP } from '../litter/sweep'
import { FallingLeaves, type Air, type Below, type LeafLook } from './fallingLeaves'

/** Room for so many leaves, and the share of those that let go which is shown. */
export interface LeafFallPlan { readonly most: number; readonly share: number }
export type LeafFallWeather = Pick<EnvironmentState, 'foliage' | 'understorey' | 'leafFall' | 'wind' | 'rainRate' | 'wetness' | 'snowCover'>

/** Leaves fall from trees up to this far around the player, and are forgotten further out, metres. */
const REACH = { trees: 26, leaves: 32 } as const
/** The trees around the player are looked for again after this way, metres. */
const LOOK_AGAIN = 2
/** After a jump over more metres, or at the start, leaves have been falling for so many seconds, reckoned in steps of this length. */
const ARRIVAL = { jump: 24, seconds: 16, step: 0.1 } as const
/** Far away leaves are hardly seen: trees lose all of theirs up to the first distance, and only this share at the edge, metres. */
const SEEN = { all: 8, atEdge: 0.2 } as const
/** Leaves that let go in each second, for every twig that is full of loose ones. */
const PER_TWIG = 0.005
/** That many in still air, more in a gust at full wind, and more in pouring rain. */
const LETS_GO = { calm: 0.45, gust: 3.2, rain: 0.6 } as const
/** Twigs of young trees have fewer leaves. */
const YOUNG = 0.5
/** Gusts come about this often, seconds, and only the upper part of the noise is one. */
const GUST = { every: 5.5, from: 0.3, to: 0.9 } as const
/** Speed of the air at full wind, m/s: always, and more in a gust. It blows down the stream and a little across. */
const BLOWS = { always: 0.6, gust: 1.7, across: 0.5 } as const
/** Leaves that come down when somebody shakes a full tree with all their strength, and how fast, per second. */
const SHAKEN = { most: 80, rate: 1.6 } as const
/** Longest part of a picture in which leaves fall, seconds: after a pause they go on where they were. */
const LONGEST = 0.05
/** Most leaves in the air at once, as a share of all there is room for: the others lie on the ground. */
const AIRBORNE = 0.6
const SEED = 4217

/** Beech and lime in the picture of all kinds of leaves; oaks have their own. */
const KINDS = [0, 1, 2, 4, 5] as const
const OAK = { species: ['oak', 'twinOak'].map(speciesIndex), kind: 7 } as const
/** As large as those on the twigs, metres. */
const LOOK = { curl: [-0.35, 0.75], size: [0.085, 0.135] } as const

/** How hard the wind blows at this moment compared with the usual, 0..1: seldom much, and never suddenly. */
export const gustAt = (seconds: number): number => smoothstep(GUST.from, GUST.to, 0.5 + 0.5 * noise2(seconds / GUST.every, 4.7))

/** Share of its leaves that a tree can still lose, 0..1. The last ones of a crown are too few to be drawn on their twigs. */
const leavesOn = (tree: TreePlacement, weather: LeafFallWeather): number => {
  const { understorey, evergreen = 0 } = SPECIES[tree.species]!
  return (understorey ? weather.understorey * YOUNG : Math.sqrt(weather.foliage)) * (1 - evergreen)
}
const twigsOf = (tree: TreePlacement) => TREE_SHAPES[tree.species]![tree.shape]!.tips

/** A tree around the player, and how much its leaves count. */
interface Near { readonly tree: TreePlacement; readonly twigs: number }
interface Shaken { readonly tree: TreePlacement; readonly left: number }
interface Place { readonly x: number; readonly z: number }

/** Nobody else is in the forest. */
const ALONE: ReadonlyMap<number, Booted> = new Map()

/** The leaves that come down from the trees around the player: which ones let go, and when. */
export class LeafFall {
  readonly leaves: FallingLeaves
  /** All that have let go since the start. */
  fallen = 0
  private readonly random = createRandom(SEED)
  private near: readonly Near[] = []
  private lookedAt: Place | null = null
  private seconds = 0
  /** How many leaves each of these trees can lose. The same list all the time, because it is made for every picture. */
  private readonly loose: number[] = []
  /** What came down before the player arrived was not seen by anybody. */
  private isArriving = false
  /** Leaves that are due but not whole ones yet. */
  private due = 0
  private shaken: readonly Shaken[] = []
  /** Where the boots were in the last picture: the player's own, and those of the others by their number in the room. */
  private soles: readonly Sole[] = []
  private readonly others = new Map<number, readonly Sole[]>()

  constructor(private readonly trees: TreeIndex, below: Below, private readonly plan: LeafFallPlan, onWater: (x: number, z: number) => void = () => {}) {
    this.leaves = new FallingLeaves(plan.most, below, this.random, (x, z) => { if (!this.isArriving) onWater(x, z) })
  }

  /** Call once per picture. `soles` are the own boots as they are drawn, always in the same order, `walkers` the other players of the room. */
  update(dt: number, eye: Place, weather: LeafFallWeather, soles: readonly Sole[] = [], walkers = ALONE): void {
    this.follow(eye, weather)
    this.pass(Math.min(dt, LONGEST), eye, weather)
    if (dt <= 0) return
    // The number of somebody who left goes to the next one who comes, and they have not walked here from there.
    for (const id of this.others.keys()) if (!walkers.has(id)) this.others.delete(id)
    for (const [id, walker] of walkers) {
      this.tread(this.others.get(id), walker.soles, dt, weather)
      this.others.set(id, walker.soles)
    }
    this.tread(this.soles, soles, dt, weather)
    this.soles = soles
  }

  private tread(before: readonly Sole[] | undefined, soles: readonly Sole[], dt: number, { wetness }: LeafFallWeather): void {
    for (let n = 0; n < soles.length; n++) {
      const from = before?.[n], to = soles[n]!
      if (from && Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) < JUMP) this.leaves.stir(from, to, dt, wetness)
    }
  }

  private follow(eye: Place, weather: LeafFallWeather): void {
    const way = this.lookedAt ? Math.hypot(eye.x - this.lookedAt.x, eye.z - this.lookedAt.z) : Infinity
    if (way < LOOK_AGAIN) return
    this.lookedAt = { x: eye.x, z: eye.z }
    this.near = this.trees.between(eye.x - REACH.trees, eye.x + REACH.trees).flatMap((tree) => {
      const away = Math.hypot(tree.x - eye.x, tree.z - eye.z)
      return away < REACH.trees ? [{ tree, twigs: twigsOf(tree).length * lerp(1, SEEN.atEdge, smoothstep(SEEN.all, REACH.trees, away)) }] : []
    })
    this.leaves.forgetBeyond(eye.x, eye.z, REACH.leaves)
    if (way < ARRIVAL.jump) return
    this.shaken = []
    this.soles = []
    this.isArriving = true
    for (let t = 0; t < ARRIVAL.seconds; t += ARRIVAL.step) this.pass(ARRIVAL.step, eye, weather)
    this.isArriving = false
  }

  private pass(dt: number, eye: Place, weather: LeafFallWeather): void {
    this.seconds += dt
    const gust = gustAt(this.seconds)
    this.loosen(dt, gust, eye, weather)
    this.rain(dt, eye)
    this.leaves.step(dt, this.airAt(gust, weather))
  }

  private airAt(gust: number, { wind, wetness, snowCover }: LeafFallWeather): Air {
    const speed = wind * (BLOWS.always + BLOWS.gust * gust)
    return { windX: speed, windZ: speed * BLOWS.across, wetness, snowCover }
  }

  /** Leaves let go on their own, from every tree as many as it has. */
  private loosen(dt: number, gust: number, eye: Place, weather: LeafFallWeather): void {
    const { near, random, loose } = this
    loose.length = near.length
    let all = 0
    for (let n = 0; n < near.length; n++) all += loose[n] = leavesOn(near[n]!.tree, weather) * near[n]!.twigs
    const often = LETS_GO.calm + LETS_GO.gust * weather.wind * gust + LETS_GO.rain * weather.rainRate
    this.due += dt * all * PER_TWIG * weather.leafFall * often * this.plan.share
    for (; this.due >= 1; this.due--) {
      let left = random() * all
      this.drop((near[loose.findIndex((some) => (left -= some) < 0)] ?? near[0]!).tree, eye)
    }
  }

  /** A shaken tree loses its leaves within a few seconds. */
  shake(tree: TreePlacement, strength: number, weather: LeafFallWeather): void {
    const count = SHAKEN.most * leavesOn(tree, weather) * Math.min(1, weather.leafFall * 2) * Math.min(1, strength) * this.plan.share
    if (count >= 1) this.shaken = [...this.shaken, { tree, left: count }]
  }

  private rain(dt: number, eye: Place): void {
    if (this.shaken.length === 0) return
    this.shaken = this.shaken.flatMap(({ tree, left }) => {
      const after = left * (1 - ease(SHAKEN.rate, dt))
      for (let n = Math.ceil(after); n < Math.ceil(left); n++) this.drop(tree, eye)
      return after < 0.5 ? [] : [{ tree, left: after }]
    })
  }

  private drop(tree: TreePlacement, eye: Place): void {
    const { leaves, random } = this
    const { position } = pick(random, twigsOf(tree))
    const { x, y, z } = rotate(treeRotation(tree), { x: position.x * tree.scale, y: position.y * tree.scale, z: position.z * tree.scale })
    if (leaves.inAir >= leaves.most * AIRBORNE || (leaves.count === leaves.most && !leaves.makeRoom(eye.x, eye.z))) return
    leaves.letGo(tree.x + x, tree.y + y, tree.z + z, this.lookOf(tree))
    this.fallen++
  }

  private lookOf({ species }: TreePlacement): LeafLook {
    const { random } = this
    return { kind: OAK.species.includes(species) ? OAK.kind : pick(random, KINDS), curl: between(random, ...LOOK.curl), tone: random(), size: between(random, ...LOOK.size) }
  }
}
