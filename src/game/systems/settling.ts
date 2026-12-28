import { length } from '../../core/math'
import type { Item } from '../../physics/physicsWorld'
import { hasLeft, placeOf, TREMBLING, type Leeway, type Place } from '../../physics/place'
import { Adrift } from './adrift'
import { Clock, every } from './clock'
import { Handiwork } from './handiwork'
import { Pushing } from './pushing'
import type { Stage, System } from './stage'

const LOOK_SECONDS = 0.25
/** What does not leave its place for so many seconds only trembles, and it falls asleep after so many. The engine itself would take two more. */
const [TREMBLES_AFTER, SLEEPS_AFTER] = [0.5, 1]
/** What has calmed down may stir more than before, or it would be let go and held back in turns. */
const CALM: Leeway = { distance: 4 * TREMBLING.distance, turn: 4 * TREMBLING.turn }
/** Faster than this it is on its way again, m/s. */
const MOVING = 0.3
/** What trembles is slower than this. Something faster has just lost its hold and begins to fall: three times as fast after one step, m/s. */
const HELD = 0.05

interface Found extends Place { readonly since: number }

/**
 * Lets stones and logs come to rest. On rough ground the physics engine finds other points in every step where the two touch, lets
 * the thing bounce off each of them a little, and so it trembles on the spot for minutes. One stone that is awake takes longer than
 * hundreds that sleep. With its spin held back it calms down, and then it is put to sleep.
 */
export class Settling implements System {
  private places: ReadonlyMap<number, Found> = new Map()
  private readonly calmed = new Set<Item>()
  private readonly isDue = every(LOOK_SECONDS)
  /** The rock that somebody pushed in the last step. */
  private pushed: Item | null = null

  constructor(private readonly stage: Stage) {}

  step(): void {
    // In every step, so that a thing that is kicked or thrown rolls as freely as ever.
    for (const item of this.calmed) if (!this.isRestless(item) || length(item.body.linvel()) > MOVING) this.calm(item, false)
    this.letLie()
    if (!this.isDue()) return
    const now = this.stage.get(Clock).time
    const restless = [...this.stage.physics.nearby].filter((item) => this.isRestless(item))
    this.places = new Map(restless.map((item) => [item.id, this.find(item, now)]))
    const isStillFor = (seconds: number) => ({ id }: Item): boolean => now - this.places.get(id)!.since >= seconds
    for (const item of restless) this.calm(item, isStillFor(TREMBLES_AFTER)(item))
    this.stage.physics.rest(restless.filter((item) => isStillFor(SLEEPS_AFTER)(item) && length(item.body.linvel()) < HELD))
  }

  /** A rock that somebody pushed stays where they let go of it: round ones rolled back down the bank, to their feet. */
  private letLie(): void {
    const { pushed } = this
    this.pushed = this.stage.get(Pushing).effort?.item ?? null
    if (pushed && pushed !== this.pushed && this.isRestless(pushed)) this.calm(pushed, true)
  }

  /** What floats is carried on as soon as the water finds a way, and what somebody moves rests when they let go of it. */
  private isRestless({ id, body }: Item): boolean {
    const { stage } = this
    return !body.isSleeping() && body.isEnabled() && body.isDynamic() && !stage.physics.led.has(id) && !stage.get(Adrift).isAfloat(id)
      && !this.isHandled(id)
  }

  private isHandled(id: number): boolean {
    return this.stage.get(Handiwork).gear.hands.item?.id === id || this.stage.get(Pushing).effort?.item?.id === id
  }

  private find(item: Item, now: number): Found {
    const [place, before] = [placeOf(item), this.places.get(item.id)]
    return before && !hasLeft(before, place.at, place.turn, this.calmed.has(item) ? CALM : TREMBLING) ? before : { ...place, since: now }
  }

  private calm(item: Item, calm: boolean): void {
    if (calm === this.calmed.has(item)) return
    this.stage.physics.holdSpin(item, calm)
    if (calm) this.calmed.add(item)
    else this.calmed.delete(item)
  }
}
