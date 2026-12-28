import type RAPIER from '@dimforge/rapier3d-compat'
import { length, vec3, type Quat, type Vec3 } from '../core/math'
import type { Item } from './physicsWorld'

type Body = RAPIER.RigidBody

const STILL = vec3(0, 0, 0)
const bodiesOf = (items: readonly Item[]): readonly Body[] => items.map(({ body }) => body)

/**
 * Puts things to sleep that the engine would keep awake for longer, or that lie where they lay before. The engine only knows whole
 * groups of things that touch each other and sleep, and only finds what a thing touches while that is awake. Both have to be respected
 * here, or things sink into the ground: see docs/design/things.md.
 */
export class Slumber {
  /** Bodies that were still moving when they were left behind. */
  private readonly interrupted = new Set<number>()
  /** Things that were put where they are to lie still, before the engine knows what they touch there. */
  private readonly laid = new Set<Item>()
  /** Things that touch each other and were put to sleep by hand, until the engine has set them aside as well. */
  private dozing: readonly (readonly Body[])[] = []

  /** `look` lets the engine find what touches what, in a step in which no time passes. */
  constructor(private readonly rapier: RAPIER.World, private readonly items: ReadonlyMap<number, Item>, private readonly look: () => void) {}

  /** Whether a thing lies still for good, and not only because nobody is near. */
  isAtRest(item: Item): boolean { return (item.body.isSleeping() || this.laid.has(item)) && !this.interrupted.has(item.body.handle) }

  /** Let things fall asleep that do not move any more, except those that touch something that does. */
  rest(items: readonly Item[]): void { this.putToSleep(bodiesOf(items)) }

  /**
   * Stop things on their way, perhaps in the air, because nobody is near. They go on as soon as the player is. Returns those that
   * cannot be stopped, because they touch something that moves on.
   */
  interrupt(bodies: readonly Body[]): readonly Body[] {
    const goingOn = this.putToSleep(bodies)
    for (const { handle } of bodies) this.interrupted.add(handle)
    for (const { handle } of goingOn) this.interrupted.delete(handle)
    return goingOn
  }

  /** The player is near these again. */
  goOn(items: readonly Item[]): void {
    for (const { body } of items) if (this.interrupted.delete(body.handle)) body.wakeUp()
  }

  /** Put a thing where it lay, to rest there. One that was `onItsWay` then goes on as soon as the player is near. */
  layStill(item: Item, position: Vec3, rotation: Quat, onItsWay: boolean): void {
    const { body } = item
    body.setTranslation(position, true)
    body.setRotation(rotation, true)
    body.setLinvel(STILL, true)
    body.setAngvel(STILL, true)
    if (onItsWay) this.interrupted.add(body.handle)
    else this.interrupted.delete(body.handle)
    this.laid.add(item)
  }

  /** Ground and walls have appeared where something may lie already: the shovel, or what another player has brought. It lies on them now. */
  groundAppeared(minX: number, maxX: number): void {
    for (const item of this.items.values()) {
      const { x } = item.body.translation()
      if (x < minX || x >= maxX || !item.body.isEnabled() || !item.body.isSleeping()) continue
      item.body.wakeUp()
      this.laid.add(item)
    }
  }

  /**
   * What was laid somewhere falls asleep there. The engine only finds what a thing touches while that is awake: of those that slept too early,
   * one in three went through the ground later. So they are awake for one step in which no time passes, and what they wake in it sleeps
   * again. Something else may wake in it as well, because what it lay on is gone: that has to fall.
   */
  comeToLie(): void {
    if (this.laid.size === 0) return
    const asleep = [...this.items.values()].filter(({ body }) => body.isSleeping())
    // Somebody may have taken one of them meanwhile, or set it moving.
    const lying = [...this.laid].filter(({ body }) => body.isEnabled() && body.isDynamic() && length(body.linvel()) === 0)
    this.laid.clear()
    this.look()
    this.putToSleep(bodiesOf(lying), bodiesOf(asleep))
  }

  /** Before each step of the engine. Whoever is woken before the engine has set the group aside wakes alone: the others have to follow. */
  watch(): void {
    if (this.dozing.length === 0) return
    const active = new Set<number>()
    this.rapier.forEachActiveRigidBody(({ handle }) => active.add(handle))
    this.dozing = this.dozing.filter((group) => {
      const isWoken = group.some((body) => !body.isSleeping())
      const waits = !isWoken && group.some(({ handle }) => active.has(handle))
      if (!waits) for (const body of group) body.setGravityScale(1, isWoken)
      if (isWoken) for (const body of group) body.wakeUp()
      return waits
    })
  }

  /** Put things to sleep, except those that touch something that is awake and has no `leave` to sleep with them. Returns the exceptions. */
  private putToSleep(bodies: readonly Body[], leave: readonly Body[] = []): readonly Body[] {
    const wanted = new Set([...bodies, ...leave].map(({ handle }) => handle))
    const seen = new Set<number>()
    const goingOn = new Set<number>()
    for (const body of bodies) {
      if (seen.has(body.handle)) continue
      const group = this.awakeAround(body)
      const mayRest = group.every(({ handle }) => wanted.has(handle))
      for (const { handle } of group) (mayRest ? seen : goingOn).add(handle)
      if (mayRest) this.doze(group)
    }
    return bodies.filter(({ handle }) => goingOn.has(handle))
  }

  /**
   * The engine sets a group aside a step later, or several if it must first find out what belongs together. Until then it pulls
   * these things down without looking at the ground below them, and they would sink into it: so they weigh nothing meanwhile.
   */
  private doze(group: readonly Body[]): void {
    for (const body of group) {
      body.sleep()
      body.setGravityScale(0, false)
    }
    this.dozing = [...this.dozing, group]
  }

  /** Everything awake that touches a body, or touches something awake that does. */
  private awakeAround(body: Body): readonly Body[] {
    const found = new Map([[body.handle, body]])
    // More of them are found while the map is gone through.
    for (const member of found.values()) for (let n = 0; n < member.numColliders(); n++) {
      this.rapier.contactPairsWith(member.collider(n), (collider) => {
        const other = collider.parent()
        if (other?.isDynamic() && !other.isSleeping()) found.set(other.handle, other)
      })
    }
    return [...found.values()]
  }
}
