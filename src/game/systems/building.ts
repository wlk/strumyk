import { add, length, rotate, scale, sub, vec3, type Vec3 } from '../../core/math'
import { Holds } from '../../physics/holds'
import { MudBodies } from '../../physics/mudBodies'
import type { Item } from '../../physics/physicsWorld'
import { PLANTED } from '../../physics/support'
import { mudName, thingName, touchedByMud, touchedByThing } from '../../physics/touching'
import { Daub, LUMP, lumpKey, type Lump, type LumpEdit } from '../../world/daub'
import { isSheltered } from '../../world/daylight'
import { MudRoof } from '../../world/mudRoof'
import { isInWater, MudWash } from '../../sim/mudWash'
import type { Strike } from '../gear'
import { every } from './clock'
import type { ImpactOn } from './collisions'
import { Handiwork } from './handiwork'
import { Erosion } from './erosion'
import type { Stage, System } from './stage'

const LOOK_SECONDS = 0.25
const WASH_SECONDS = 0.5
/** Whatever loses its hold can bring down what stands this close to it along the stream, metres. The rest is looked at in the next round. */
const AROUND = 4
/** So many lumps come down at one look: a big wall crumbles, and does not vanish. */
const AT_ONCE = 8
/** Half as long as the longest wood that anybody stands up, metres. */
const HALF_WOOD = 1.6
/** What stands has been moved when it is this far from where it was, metres. */
const MOVED = 0.02
/** Something this slow can be plastered over, m/s. */
const STILL = 0.1
/** A knock that brings wood down that only leans: change of speed times weight, kg m/s. A boot has more, a twig less. */
const TOPPLES = 6
/** A blow knocks this share off a lump of mud, and at least so much, cubic metres. */
const KNOCKED_OFF = { share: 0.45, least: 0.004 } as const
/** Wood that is knocked over gets a push away from the player, m/s. */
const PUSHED = 0.8
/** Soil that falls off is heaped up below, and beside that if there is no room: metres along and across the stream. */
const SLIDES = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]] as const
/** As far as others are asked who looks after a place, metres. */
const KEPT = 60

/** Between two places along the stream, metres. */
interface Stretch { readonly from: number; readonly to: number }

const boxOf = ({ x, y, z }: Vec3): readonly [low: Vec3, high: Vec3] =>
  [vec3(x - HALF_WOOD, y - HALF_WOOD, z - HALF_WOOD), vec3(x + HALF_WOOD, y + HALF_WOOD, z + HALF_WOOD)]

/**
 * What players build: sticks and branches that stand or lean, and the mud that holds them together. All of it stays in its place
 * without moving, which costs nothing, and is looked at again only when something beside it has changed.
 */
export class Building implements System {
  /** The mud on wood and stones. */
  readonly daub = new Daub()
  /** The same mud, as the rain meets it. */
  readonly roof: MudRoof
  private readonly bodies: MudBodies
  private readonly wash: MudWash
  private readonly isDue = every(LOOK_SECONDS)
  private readonly washes = every(WASH_SECONDS)
  private readonly holds: Holds
  /** All that stands fast, and where. */
  private standing: ReadonlyMap<number, Vec3> = new Map()
  /** Whether `holds` knows all that was built here. */
  private isKnown = false
  private readonly touched = new Set<number>()
  /** Places along the stream where something may have lost its hold: since the last look, those before that, and what is looked at now. */
  private doubts: readonly number[] = []
  private ripe: readonly number[] = []
  private stretch: Stretch | null = null

  constructor(private readonly stage: Stage) {
    const { physics, ground, water, saved, events } = stage
    if (saved) this.daub.apply(saved.mud)
    this.bodies = new MudBodies(physics, this.daub)
    this.roof = new MudRoof(this.daub)
    water.followMud(this.daub)
    this.wash = new MudWash(this.daub, water.sim, (x, z, volume) => stage.get(Erosion).sediment.add(x, z, volume, WASH_SECONDS))
    this.holds = new Holds(physics, this.groundAt, this.lumpAt, (item) => this.isPlanted(item))
    this.daub.onChange((edits, by) => {
      for (const { before, after } of edits) {
        const { at } = (before ?? after)!
        if (!after) this.holds.forget(mudName(lumpKey(before!)))
        this.holds.forgetAround(at)
        if (after && after.volume > (before?.volume ?? 0)) { if (by !== 'before') this.bind(after, by === 'self') }
        else this.doubt(at.x)
      }
      if (by === 'other') this.cloud(edits)
    })
    ground.onChange(({ i0, i1, k0, k1 }) => {
      if (!this.hasBuilt) return
      const { minX, minZ, cell } = ground
      const [from, to] = [minX + i0 * cell, minX + i1 * cell]
      this.holds.forgetAround(vec3(from, -Infinity, minZ + k0 * cell), vec3(to, Infinity, minZ + k1 * cell))
      for (let x = from; x < to + AROUND; x += AROUND) this.doubt(Math.min(x, to))
    })
    events.on('strike', (event, own) => { if (own) this.strike(event) })
  }

  /** The name of a lump by its collider. */
  get lumpAt(): (handle: number) => string | null { return this.bodies.lumpAt }

  /** Whether something above keeps rain and snow away: a floor of the tower, or mud. */
  readonly keepsDry = (place: Vec3): boolean => isSheltered(place) || this.roof.covers(place)

  /** Mud that the stream took where another player looks after it makes the water brown here as well. */
  private cloud(edits: readonly LumpEdit[]): void {
    const { stage, stage: { water: { sim } } } = this
    const taken = edits.flatMap(({ before, after }) => {
      const volume = (before?.volume ?? 0) - (after?.volume ?? 0)
      return before && volume > 0 && isInWater(sim, before) ? [{ x: before.at.x, z: before.at.z, volume }] : []
    })
    if (taken.length > 0) stage.get(Erosion).takenElsewhere(taken)
  }

  private get hasBuilt(): boolean { return this.standing.size > 0 || this.daub.count > 0 }
  private doubt(x: number): void { if (!this.doubts.includes(x)) this.doubts = [...this.doubts, x] }
  private readonly groundAt = (x: number, z: number): number => this.stage.ground.heightAt(x, z)

  step(): void {
    this.holds.refill()
    if (this.washes() && this.daub.count > 0) this.wear()
    if (this.isDue()) {
      this.look()
      this.stretch ??= this.nextStretch()
      // Whatever came up just now waits for the next time: others may be about to say more about it.
      this.ripe = [...new Set([...this.ripe, ...this.doubts])]
      this.doubts = []
    }
    if (this.stretch) {
      if (this.examine(this.stretch)) this.stretch = null
    } else if (!this.isKnown) {
      const { x } = this.stage.player.feet
      this.isKnown = this.holds.learn(...this.builtBetween(x - KEPT, x + KEPT))
    }
  }

  private nextStretch(): Stretch | null {
    const [x, ...others] = this.ripe.toSorted((a, b) => a - b)
    if (x === undefined) return null
    // What stands close together is looked at once.
    const near = others.filter((other) => other - x < AROUND)
    this.ripe = others.slice(near.length)
    return { from: x - AROUND, to: (near.at(-1) ?? x) + AROUND }
  }

  private builtBetween(from: number, to: number): readonly [things: readonly Item[], lumps: readonly Lump[]] {
    const { physics } = this.stage
    const isThere = (x: number): boolean => x >= from && x <= to
    return [[...physics.nearby].filter((item) => physics.isFast(item) && isThere(item.body.translation().x)), [...this.daub.all].filter(({ at }) => isThere(at.x))]
  }

  /**
   * Where several players are, one of them decides for all. Never somebody far away: the wood is not there for them, and all
   * the mud on it would seem to hang in the air.
   */
  private decides(x: number): boolean {
    const { player: { feet }, companions } = this.stage
    return Math.abs(x - feet.x) < KEPT && companions.keeps(x, KEPT)
  }

  /** Where several players are, the water takes mud only where one of them looks after it. */
  private wear(): void {
    const lumps = [...this.daub.all].filter(({ at }) => this.decides(at.x))
    this.wash.step(WASH_SECONDS, lumps, (lump) => this.isHeld(lump))
  }

  /** Mud on wood or stones, and not only on other mud. As long as nobody has looked, it holds. */
  private isHeld(lump: Lump): boolean {
    return this.holds.touchesOfMud(lump)?.some(({ by, isGround }) => (by === null ? !isGround : by.startsWith('thing'))) ?? true
  }

  /** Notice what was stood up or taken away, and whether what it leaned on is still there. */
  private look(): void {
    const { physics } = this.stage
    const standing = new Map<number, Vec3>()
    for (const item of physics.nearby) {
      if (!physics.isFast(item)) continue
      const [before, at] = [this.standing.get(item.id), item.body.translation()]
      const isWhereItWas = before !== undefined && length(sub(before, at)) < MOVED
      standing.set(item.id, isWhereItWas ? before : at)
      if (isWhereItWas) continue
      this.holds.forget(thingName(item.id))
      this.holds.forgetAround(...boxOf(at))
    }
    for (const [id, at] of this.standing) {
      if (standing.has(id)) continue
      // What is out of sight stands as it stood.
      if (this.isFastStill(id)) standing.set(id, at)
      else if (physics.items.has(id)) {
        this.holds.forget(thingName(id))
        this.doubt(at.x)
      }
    }
    for (const x of this.holds.slipped()) this.doubt(x)
    this.standing = standing
    this.isKnown = false
  }

  private isFastStill(id: number): boolean {
    const item = this.stage.physics.items.get(id)
    return item !== undefined && this.stage.physics.isFast(item)
  }

  /** Let fall what has lost its hold. Returns whether that is done: to look at all of it can take several steps. */
  private examine({ from, to }: Stretch): boolean {
    if (!this.decides((from + to) / 2)) return true
    const [things, lumps] = this.builtBetween(from, to)
    const falling = this.holds.falling(things, lumps)
    if (!falling) return false
    const mud = lumps.filter((lump) => falling.has(mudName(lumpKey(lump)))).toSorted((a, b) => a.at.y - b.at.y)
    for (const lump of mud.slice(0, AT_ONCE)) this.crumble(lump, lump.volume)
    // The rest comes down with the next look, and only then the wood in it: loose wood cannot be where mud is.
    if (mud.length <= AT_ONCE) for (const item of things) if (falling.has(thingName(item.id))) this.letFall(item)
    return true
  }

  /** A stick that was pushed upright into the soil. */
  private isPlanted({ kind, shape, scale: size, body }: Item): boolean {
    if (kind !== 'stick' || shape.kind === 'rock') return false
    const main = shape.limbs[0]!
    const [a, b] = [main[0]!, main.at(-1)!].map((end) => add(body.translation(), rotate(body.rotation(), scale(end, size)))) as [Vec3, Vec3]
    const [low, high] = a.y < b.y ? [a, b] : [b, a]
    return (high.y - low.y) / length(sub(high, low)) > PLANTED.steep && this.groundAt(low.x, low.z) - low.y > PLANTED.deep
  }

  /** Mud holds whatever it was thrown on, but not what somebody has in their hands. Whoever threw it looks after that from now on. */
  private bind(lump: Lump, isOwn: boolean): void {
    const { physics } = this.stage
    const inHands = this.stage.get(Handiwork).gear.hands.things.map(({ id }) => id)
    for (const { loose } of touchedByMud(physics, lump, this.groundAt, this.lumpAt)) {
      const item = loose === null ? undefined : physics.items.get(loose)
      if (item && item.kind !== 'shovel' && !inHands.includes(item.id) && length(item.body.linvel()) < STILL) {
        physics.setFast(item, true)
        if (isOwn) this.touched.add(item.id)
      }
    }
  }

  /** Soil falls off a lump and lies on the ground below, or in the stream. */
  private crumble(lump: Lump, volume: number): void {
    const taken = this.daub.take(lumpKey(lump), volume)
    const { ground, events } = this.stage
    // Where the ground is as high as it can be, it slides off to the sides.
    let left = taken
    for (const [dx, dz] of SLIDES) if (left > 0) left -= ground.heap(lump.at.x + dx, lump.at.z + dz, left)
    events.add({ type: 'soil', action: 'crumble', position: lump.at, volume: taken })
  }

  private letFall(item: Item, push = vec3(0, 0, 0)): void {
    this.stage.physics.setFast(item, false)
    item.body.setLinvel(push, true)
    this.touched.add(item.id)
  }

  /** Wood that this player bound with mud or let fall since the last call: from now on they say where it is. */
  takeTouched(): readonly number[] {
    const touched = [...this.touched]
    this.touched.clear()
    return touched
  }

  /**
   * Wood that is pulled out or knocked over tears off the mud on it: loose wood cannot be where mud is. `push`: how fast it goes then, m/s.
   */
  loosen(item: Item, push?: Vec3): void {
    if (!this.stage.physics.isFast(item)) return
    for (const lump of this.mudOn(item)) this.crumble(lump, lump.volume)
    this.letFall(item, push)
  }

  private mudOn(item: Item): readonly Lump[] {
    const names = new Set(touchedByThing(this.stage.physics, item, this.groundAt, this.lumpAt).map(({ by }) => by))
    return [...this.daub.all].filter((lump) => names.has(mudName(lumpKey(lump))))
  }

  /** A blow or a kick: mud breaks off, and wood that nothing else holds comes down. */
  private strike({ target, position }: Strike): void {
    if (target.type === 'mud') return this.knock(this.nearest(position))
    const item = target.type === 'item' ? this.stage.physics.items.get(target.id) : undefined
    if (item) this.jolt(item, position)
  }

  /** Something flew against what was built. `force`: change of speed times weight, kg m/s. */
  hit({ other, position, force }: ImpactOn): void {
    if (force < TOPPLES) return
    if (other.type === 'mud') return this.knock(this.nearest(position))
    const item = other.type === 'item' ? this.stage.physics.items.get(other.id) : undefined
    if (item) this.jolt(item, position)
  }

  private jolt(item: Item, position: Vec3): void {
    if (!this.stage.physics.isFast(item)) return
    const mud = this.mudOn(item)
    if (mud.length > 0) return this.knock(mud.toSorted((a, b) => length(sub(a.at, position)) - length(sub(b.at, position)))[0]!)
    const { feet } = this.stage.player
    const away = vec3(position.x - feet.x, 0, position.z - feet.z)
    this.loosen(item, scale(away, PUSHED / Math.max(0.1, length(away))))
  }

  private nearest(position: Vec3): Lump | null {
    let best: Lump | null = null
    for (const lump of this.daub.all) if (!best || length(sub(lump.at, position)) < length(sub(best.at, position))) best = lump
    return best
  }

  private knock(lump: Lump | null): void {
    if (lump) this.crumble(lump, Math.max(KNOCKED_OFF.least, LUMP.least, lump.volume * KNOCKED_OFF.share))
  }
}
