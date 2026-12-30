import { quatFromYaw, vec3, type Quat, type Vec3 } from '../../core/math'
import { between, createRandom } from '../../core/random'
import { MOST_PLAYERS } from '../../net/wire'
import type { Item } from '../../physics/physicsWorld'
import { findHeapSpot, HEAP } from '../../player/heapSpot'
import { isOnCliff } from '../../world/canyon'
import { limitToRange } from '../../world/land/range'
import { isSpareStone, SPARE_STONES, spareIn, thingOf, type Thing } from '../../world/thingNumbers'
import { Approach } from './approach'
import { Clock } from './clock'
import { Gaze } from './gaze'
import type { Stage, System } from './stage'

/** What became of the wish for stones. */
export type Wish = 'given' | 'noneLeft' | 'noRoom'

/** A small heap from the ground up: in each layer so many stones, so far from the middle, and let fall from so high above the ground, metres. */
const LAYERS = [
  { stones: 1, out: 0, high: 0.12 },
  { stones: 6, out: 0.21, high: 0.13 },
  { stones: 5, out: 0.14, high: 0.27 },
  { stones: 3, out: 0.08, high: 0.38 },
  { stones: 1, out: 0, high: 0.48 },
] as const
const IN_A_HEAP = LAYERS.reduce((sum, { stones }) => sum + stones, 0)
/**
 * They come one after the other, and none lies exactly like the last one. Their spin is held back until all of them lie, or most would roll out
 * of the heap: seconds, metres and radians.
 */
const FALLING = { apart: 0.05, aside: 0.03, turned: 0.6, calmed: 2 } as const
/** Deeper in the water nobody would find them again, metres. */
const DEEPEST = 0.6
/** Nobody gets stones on their feet, metres from their middle to that of the heap. */
const FROM_FEET = HEAP.radius + 0.4

interface Coming { readonly stone: Thing; readonly at: Vec3; readonly turn: Quat; readonly due: number }

/**
 * Stones for somebody who asks for them. They have their numbers from the beginning, so that saved walks and the others in a room
 * can speak of them like of all other things.
 */
export class SpareStones implements System {
  private coming: readonly Coming[] = []
  /** Stones whose spin is held back, and until when. */
  private calmed: ReadonlyMap<number, number> = new Map()
  private readonly touched = new Set<number>()

  constructor(private readonly stage: Stage) {}

  step(): void {
    const { time } = this.stage.get(Clock)
    if (this.coming.length > 0) this.drop(time)
    if (this.calmed.size > 0) this.letRoll(time)
  }

  private drop(time: number): void {
    const due = this.coming.filter((next) => next.due <= time)
    this.coming = this.coming.filter((next) => next.due > time)
    for (const { stone: { id }, at, turn } of due) {
      const item = this.appear(id, { position: at, rotation: turn })
      if (item) this.stage.physics.holdSpin(item, true)
      this.touched.add(id)
    }
    this.calmed = new Map([...this.calmed, ...due.map(({ stone }): [number, number] => [stone.id, time + FALLING.calmed])])
  }

  private letRoll(time: number): void {
    const { items } = this.stage.physics
    for (const [id, until] of this.calmed) if (until <= time) this.stage.physics.holdSpin(items.get(id)!, false)
    this.calmed = new Map([...this.calmed].filter(([, until]) => until > time))
  }

  /** A small heap where the player looks, or as close to that as there is room for it. */
  give(): Wish {
    const stones = this.next()
    if (stones.length < IN_A_HEAP) return 'noneLeft'
    const spot = findHeapSpot(this.stage.physics, this.stage.get(Gaze).view, (x, z) => this.allows(x, z))
    if (!spot) return 'noRoom'
    this.coming = [...this.coming, ...this.pile(spot, stones)]
    return 'given'
  }

  /** Stones that have come into being since the last call: the others in the room have to hear of them. */
  takeTouched(): readonly number[] {
    const touched = [...this.touched]
    this.touched.clear()
    return touched
  }

  /** One that somebody has asked for: here, or where another player is. Null for the number of anything else. */
  appear(id: number, { position, rotation }: { readonly position: Vec3; readonly rotation: Quat }): Item | null {
    const { physics, layout } = this.stage
    const known = physics.items.get(id)
    if (known || !isSpareStone(layout, id)) return known ?? null
    const item = physics.addItem(thingOf(layout, id)!, position, rotation)
    // It counts as near from now on, and not only when the player has gone on.
    physics.setStored(item, false)
    return item
  }

  /**
   * The next ones that nobody has, the biggest first. Each player of a room has a share of their own: two who ask at the same moment
   * must not get the same stones.
   */
  private next(): readonly Thing[] {
    const { stage, stage: { layout, physics, companions: { self } } } = this
    // Those of an earlier walk lie where the player has not been yet. A stone in two places would make the walk unreadable.
    const elsewhere = new Set([...this.coming.map(({ stone }) => stone.id), ...stage.get(Approach).waiting.map(({ id }) => id)])
    const own = Array.from({ length: Math.floor(SPARE_STONES / MOST_PLAYERS) }, (_, n) => spareIn(layout, n * MOST_PLAYERS + self))
    return own.filter((id) => !physics.items.has(id) && !elsewhere.has(id)).slice(0, IN_A_HEAP).map((id) => thingOf(layout, id)!).sort((a, b) => b.scale - a.scale)
  }

  private pile({ x, y, z }: Vec3, stones: readonly Thing[]): readonly Coming[] {
    const random = createRandom(stones[0]!.id)
    const { time } = this.stage.get(Clock)
    const [turned, places] = [random() * 2 * Math.PI, LAYERS.flatMap(({ stones: count, out, high }) => Array.from({ length: count }, (_, n) => ({ out, high, way: (n / count) * 2 * Math.PI })))]
    return stones.map((stone, n) => {
      const { out, high, way } = places[n]!
      const [aside, along] = [between(random, -FALLING.aside, FALLING.aside), turned + way + (random() - 0.5) * FALLING.turned]
      return { stone, at: vec3(x + Math.cos(along) * out + aside, y + high, z + Math.sin(along) * out - aside), turn: quatFromYaw(random() * 2 * Math.PI), due: time + n * FALLING.apart }
    })
  }

  /** What the physics engine does not know: how deep the water is, where the walls of the canyon are, how far players get, and where they stand. */
  private allows(x: number, z: number): boolean {
    const { player, companions, water } = this.stage
    if (limitToRange(x, z).limited || isOnCliff(x, z, HEAP.radius) || water.sim.depthAt(x, z) > DEEPEST) return false
    return [player.feet, ...companions.all.map(({ now }) => now.feet)].every((feet) => Math.hypot(feet.x - x, feet.z - z) > FROM_FEET)
  }
}
