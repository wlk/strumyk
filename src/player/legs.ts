import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, clamp01, dot, length, lerp, scale, smoothstep, sub, vec3, type Vec3 } from '../core/math'
import { FILTER, type Item, type PhysicsWorld } from '../physics/physicsWorld'
import type { ItemKind } from '../world/layout'
import type { Player } from './player'

/** Shins and feet: a bit wider than the body, so things are met before the player stands on them. */
const SHIN = { half: 0.1, radius: 0.33, height: 0.42 } as const
/** What a leg can push with, newtons. */
const FORCE = 190
/** Slower than this nobody pushes, m/s. */
const SLOWEST = 0.25
/** Whoever is stopped by something leans against it as if they went at this share of the speed they want. */
const LEANING = 0.3
/** What lies further behind the middle of the body than this is not pushed, and what is less far beside it lies under the feet, metres. */
const REACH = { behind: 0.05, below: 0.06 } as const
/** Whoever brushes along the side of something does not push it: less than this share of the way leads into it. */
const BRUSHING = 0.35

/** How a thing gives way to a leg that walks into it. */
interface Yielding {
  /** The ground keeps it with this much force for each of its kilograms, newtons. */
  readonly held: number
  /** It gets no faster than this share of the speed of the walker: thin things, and those that stop somebody. */
  readonly ahead: readonly [thin: number, thick: number]
  /** It hops by this share of the push instead of digging into the ground. */
  readonly lift: number
  /** It is met where it is nearest to the shin, and turns over. Otherwise the boot meets it low down, and it slides. */
  readonly rolls: boolean
}
/** A log goes along with whoever walks on, and slows them down. */
const WOOD: Yielding = { held: 0.9, ahead: [0.5, 0.85], lift: 0.12, rolls: true }
/** All that is light is scuffed along for a bit, and left behind. */
const LIGHT: Yielding = { held: 0.9, ahead: [0.6, 0.6], lift: 0.08, rolls: true }
/**
 * A stone lies in a bed of its own in the soil. What is left of the push after the ground has kept its share scuffs a small one aside,
 * slower than the walker, who leaves it behind. Before, stones of any weight rolled ahead of the boots like balls.
 */
const BEDDED: Yielding = { held: 24, ahead: [0.3, 0.3], lift: 0, rolls: false }
const YIELDING: Record<ItemKind, Yielding> = { rock: BEDDED, stick: LIGHT, branch: WOOD, log: WOOD, shovel: LIGHT, bark: LIGHT, fungus: LIGHT, moss: LIGHT }

/**
 * Whatever lies on the ground has sunk into it a little, and does not move at once: only when somebody has tried to walk on against it
 * for so many metres, `thin` for a stick and `thick` for a log, and more for each of its kilograms. From then on the push grows over some
 * more metres. It is forgotten within a moment, metres per second, so nobody moves a log with many short steps against it.
 */
const GIVES = { thin: 0.13, thick: 0.65, perKilogram: 0.0045, grows: [0.1, 0.5], forgotten: 2.5 } as const
/** Half the thickness of wood that is stepped over like a stick, and from which on it stops a walker until it gives way, metres. */
const STOPS = [0.03, 0.055] as const
/** Whoever runs is not stopped by something small: every m/s above a walk counts like so many metres of pushing. */
const MOMENTUM = { from: 2.1, metres: 0.35 } as const
/** What moves faster than this does not lie firm any more, and what is slower than the second one has come to rest, m/s. */
const [MOVING, RESTING] = [0.15, 0.04]
/** Leaves and soil stop what the legs do not push any more, m/s². Logs rolled on for a metre after a nudge. */
const BRAKE = 3
/** What has rolled so far away from the walker is on its own, metres. */
const GONE = 3
/** Something is too heavy, or a tree is behind it, if it has not come along for so many metres of walking: each of its own makes up for some of those. */
const IN_VAIN = { metres: 0.9, madeUp: 3 } as const
const LEVEL = { x: 0, y: 0, z: 0, w: 1 }

/** The ground below the things. */
export interface Bed {
  /** How much firmer it holds a thing than the leaves of the forest floor, which are 1. */
  readonly firmnessAt: (x: number, z: number) => number
  /** The water carries it: then nothing holds it. */
  readonly isAfloat: (id: number) => boolean
}
const LEAVES: Bed = { firmnessAt: () => 1, isAfloat: () => false }

/** Something firm at the legs: which way it is, and which share of a movement toward it it stops. */
export interface Against { readonly toward: Vec3; readonly share: number }
/** What whoever walks feels at the legs. */
export interface Resistance {
  /** How much pushing slows them down: 1 is not at all. */
  readonly load: number
  readonly against: readonly Against[]
  /** What no leg can move. Whoever goes on walking against that steps onto it. */
  readonly firm: ReadonlySet<number>
}
/** Nothing is in the way. */
export const FREE: Resistance = { load: 1, against: [], firm: new Set() }

/** Where the legs meet a thing: which way that is, and half the thickness of it there, metres. */
interface Contact { readonly item: Item; readonly at: Vec3; readonly toward: Vec3; readonly into: number; readonly thickness: number }
/** What somebody who walks does with the legs: the way, how fast they want to go, and how fast the legs push, m/s. */
interface Stride { readonly way: Vec3; readonly wanted: number; readonly speed: number; readonly dt: number }

/** How far somebody has tried to walk on against a thing, and how much of that in vain after it should have given way, metres. */
interface Pressed { readonly strain: number; readonly vain: number }
interface Push extends Pressed { readonly gives: number; readonly isFirm: boolean; readonly burden: number }

const level = ({ x, z }: Vec3): Vec3 => vec3(x, 0, z)

/** Whatever lies in the way is pushed along by walking against it, but only by somebody who goes on with it. */
export class Legs {
  private readonly shape = new RAPIER.Capsule(SHIN.half, SHIN.radius)
  private pressed: ReadonlyMap<number, Pressed> = new Map()

  constructor(private readonly world: PhysicsWorld, private readonly bed: Bed = LEAVES) {}

  /** `skip` is the thing in the hands. */
  step({ push, wish, feet }: Player, skip: number | null, dt: number): Resistance {
    const [moving, wanted] = [length(push), length(wish)]
    const stride: Stride = { way: scale(wanted > 0 ? wish : push, 1 / Math.max(1e-6, wanted > 0 ? wanted : moving)), wanted, speed: Math.max(moving, wanted * LEANING), dt }
    const contacts = Math.max(moving, wanted) < SLOWEST ? [] : this.contactsOf(vec3(feet.x, feet.y + SHIN.height, feet.z), stride.way, skip)
    if (contacts.length === 0 && this.pressed.size === 0) return FREE
    const pressed = new Map<number, Pressed>()
    const against: Against[] = []
    const firm = new Set<number>()
    let load = 0
    for (const contact of contacts) {
      const { item, toward, thickness } = contact
      const before = this.pressed.get(item.id) ?? { strain: Math.max(0, moving - MOMENTUM.from) * MOMENTUM.metres, vain: 0 }
      const push = this.press(contact, before, stride)
      pressed.set(item.id, push)
      if (push.strain < push.gives) against.push({ toward, share: this.stopsBy(item, thickness) })
      else if (push.isFirm) firm.add(item.id)
      else load += push.burden
    }
    this.leave(pressed, feet, skip, dt)
    this.pressed = pressed
    return { load: clamp(1 / (1 + load * 0.045), 0.35, 1), against, firm }
  }

  /** It was kicked: from now on it goes its own way, and the legs do not brake it. */
  letGo(id: number): void { this.pressed = new Map([...this.pressed].filter(([other]) => other !== id)) }

  /** Somebody walks against it. It holds until they have done that for long enough, and then it is pushed. */
  private press({ item, at, into, thickness }: Contact, before: Pressed, { way, wanted, speed, dt }: Stride): Push {
    const { held, ahead } = YIELDING[item.kind]
    const { x, z } = item.body.translation()
    const isAfloat = this.bed.isAfloat(item.id)
    const firmness = isAfloat ? 0 : this.bed.firmnessAt(x, z)
    const thick = this.stopsBy(item, thickness)
    const gives = (lerp(GIVES.thin, GIVES.thick, thick) + GIVES.perKilogram * item.mass) * firmness
    const force = FORCE - held * firmness * item.mass
    // What is on its way already does not have to be broken loose.
    const moves = length(level(item.body.linvel()))
    const [grows, tried] = [lerp(...GIVES.grows, thick), wanted * into * dt]
    const strain = Math.min(gives + grows, Math.max(moves > MOVING ? gives : 0, before.strain + tried))
    // Whoever only comes to a stop does not push any more.
    if (wanted === 0) this.brake(item, dt)
    else if (strain >= gives && force > 0) this.shove(item, at, way, speed * lerp(...ahead, thick) * into, force * clamp01((strain - gives) / grows + (isAfloat ? 1 : 0)) * dt)
    const vain = strain < gives ? 0 : Math.max(0, before.vain + tried - moves * dt * IN_VAIN.madeUp)
    return { strain, vain, gives, isFirm: force <= 0 || vain > IN_VAIN.metres, burden: item.mass * Math.max(1, firmness) }
  }

  private shove({ body, mass, kind }: Item, at: Vec3, way: Vec3, speed: number, most: number): void {
    const { lift, rolls } = YIELDING[kind]
    const missing = speed - dot(rolls ? body.velocityAtPoint(at) : body.linvel(), way)
    if (missing <= 0 || most <= 0) return
    const impulse = scale(vec3(way.x, lift, way.z), Math.min(missing * mass * 0.5, most))
    if (rolls) body.applyImpulseAtPoint(impulse, at, true)
    else body.applyImpulse(impulse, true)
  }

  /** What the legs do not touch any more comes to rest, and lies firm again soon after. */
  private leave(pressed: Map<number, Pressed>, feet: Vec3, skip: number | null, dt: number): void {
    for (const [id, before] of this.pressed) {
      const item = this.world.items.get(id)
      if (pressed.has(id) || id === skip || !item?.body.isDynamic() || length(sub(level(item.body.translation()), level(feet))) > GONE) continue
      const strain = Math.max(0, before.strain - GIVES.forgotten * dt)
      const isMoving = !item.body.isSleeping() && this.brake(item, dt)
      if (strain > 0 || isMoving) pressed.set(id, { strain, vain: 0 })
    }
  }

  /** Returns whether it still moves. A steep slope pulls harder than that: there it rolls on. */
  private brake({ id, kind, mass, body }: Item, dt: number): boolean {
    const [moving, { x, z }] = [level(body.linvel()), body.translation()]
    const speed = length(moving)
    if (speed < RESTING) return false
    if (YIELDING[kind].rolls && !this.bed.isAfloat(id)) body.applyImpulse(scale(moving, (-mass * Math.min(speed, BRAKE * this.bed.firmnessAt(x, z) * dt)) / speed), true)
    return true
  }

  /** Which share of a step toward it a thing stops as long as it lies firm. Nobody is stopped by a stick, and stones are stepped onto. */
  private stopsBy({ kind }: Item, thickness: number): number { return YIELDING[kind] === WOOD ? smoothstep(...STOPS, thickness) : 0 }

  /** The things at the legs that somebody who goes this way walks into, each where it is nearest. */
  private contactsOf(middle: Vec3, way: Vec3, skip: number | null): readonly Contact[] {
    const nearest = new Map<number, { readonly at: Vec3; readonly distance: number; readonly thickness: number }>()
    this.world.rapier.intersectionsWithShape(middle, LEVEL, this.shape, (collider) => {
      const owner = this.world.ownerOf(collider.handle)
      const at = owner.type === 'item' && owner.id !== skip ? collider.projectPoint(middle, true)?.point : null
      if (owner.type !== 'item' || !at) return true
      const distance = length(sub(at, middle))
      if (distance < (nearest.get(owner.id)?.distance ?? Infinity)) nearest.set(owner.id, { at, distance, thickness: collider.radius() ?? 0 })
      return true
    }, undefined, FILTER.items)
    return [...nearest].flatMap(([id, { at, thickness }]) => {
      const item = this.world.items.get(id)
      const beside = level(sub(at, middle))
      const away = length(beside)
      // Behind the player nothing is pushed, nor what they stand on.
      if (!item?.body.isDynamic() || dot(beside, way) < -REACH.behind) return []
      const toward = away > REACH.below ? scale(beside, 1 / away) : way
      const into = dot(toward, way)
      return into > BRUSHING ? [{ item, at, toward, into, thickness }] : []
    })
  }
}
