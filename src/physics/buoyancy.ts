import { add, clamp01, length, rotate, type Quat, type Vec3 } from '../core/math'
import { WORLD } from '../world/stream'
import type { Item } from './physicsWorld'
import { hasLeft, TREMBLING, type Place } from './place'

export interface WaterField {
  /** Water surface height, or null where it is dry. */
  surfaceAt(x: number, z: number): number | null
  velocityAt(x: number, z: number): { readonly x: number; readonly z: number }
}

const WATER = 1000
const G = 9.81
/** Push per square metre and (m/s)^2, and a smaller part that also works at low speed. */
const DRAG = 620
const VISCOUS = 90

export interface WaterContact {
  readonly itemId: number
  /** 0 = dry, 1 = fully under water. */
  readonly submerged: number
  /** The water carries it. */
  readonly afloat: boolean
  readonly position: Vec3
  readonly speed: number
}

/** Less buoyancy than this share of its weight does not lift a thing off the ground. */
const LIFTS = 0.75
/** What the water carries, but not out of its place for so many seconds, is held by something. Slow drifting takes it further. */
const HELD_AFTER = 4
/** The water has changed if a thing is so much deeper in it, as a share of its volume, or the current is so much different, m/s. */
const CHANGED = { submerged: 0.02, current: 0.03 } as const

/** Where the float points of a thing are in the world, three numbers each, and the place of the thing that they belong to. */
interface Placed { readonly position: Vec3; readonly rotation: Quat; readonly points: Float64Array }

/** Nearly everything in the forest lies still, so this is worked out once and not in every step. */
const places = new WeakMap<Item, Placed>()

const isAt = (place: Placed, { x, y, z }: Vec3, turn: Quat): boolean => {
  const { position, rotation } = place
  return position.x === x && position.y === y && position.z === z
    && rotation.x === turn.x && rotation.y === turn.y && rotation.z === turn.z && rotation.w === turn.w
}

const pointsOf = (item: Item, position: Vec3, rotation: Quat): Float64Array => {
  const known = places.get(item)
  if (known && isAt(known, position, rotation)) return known.points
  const points = known?.points ?? new Float64Array(item.floats.length * 3)
  item.floats.forEach(({ local }, n) => {
    const { x, y, z } = add(position, rotate(rotation, local))
    points[3 * n] = x
    points[3 * n + 1] = y
    points[3 * n + 2] = z
  })
  places.set(item, { position, rotation, points })
  return points
}

/** The water around a thing: which part of the thing is in it, and how it flows by, m/s. */
interface Around { readonly submerged: number; readonly x: number; readonly z: number }

/** Where something afloat is, for how long it has not gone from there, seconds, and the water around it. */
interface Berth extends Place { readonly seconds: number; readonly around: Around }

const berths = new WeakMap<Item, Berth>()

/** Whether a thing sleeps where the water holds it. It does not lie there for good. */
export const sleepsOnWater = (item: Item): boolean => item.body.isSleeping() && berths.has(item)

/** The water does not carry a thing, or no longer. If it slept there, nothing else may hold it up now: it has to come down. */
const leaveBerth = (item: Item): void => {
  if (berths.delete(item) && item.body.isSleeping()) item.body.wakeUp()
}

const isSame = (a: Around, b: Around): boolean =>
  Math.abs(a.submerged - b.submerged) < CHANGED.submerged && Math.hypot(a.x - b.x, a.z - b.z) < CHANGED.current

const currentAt = (water: WaterField, points: Float64Array): { readonly x: number; readonly z: number } => {
  const count = points.length / 3
  let [x, z] = [0, 0]
  for (let n = 0; n < count; n++) {
    const flow = water.velocityAt(points[3 * n]!, points[3 * n + 2]!)
    x += flow.x / count
    z += flow.z / count
  }
  return { x, z }
}

/**
 * Whether the water has to keep a thing awake that it carries. Much of the wood in the stream is stuck between stones or at the
 * bank, and pushing it there in every step costs more than all the water. It may fall asleep, and sleeps until the water changes.
 */
const keepsAwake = (item: Item, position: Vec3, rotation: Quat, around: Around, dt: number): boolean => {
  const known = berths.get(item)
  // Somebody may have carried it to another place meanwhile.
  const before = known && !hasLeft(known, position, rotation, TREMBLING) ? known : null
  if (item.body.isSleeping()) {
    if (before && isSame(before.around, around)) return false
    berths.delete(item)
    return true
  }
  const berth = before ? { ...before, seconds: before.seconds + dt, around } : { at: position, turn: rotation, seconds: 0, around }
  berths.set(item, berth)
  return berth.seconds < HELD_AFTER
}

/** Which part of a float point is under water, 0..1. */
const underWater = (water: WaterField, points: Float64Array, n: number, radius: number): number => {
  const surface = water.surfaceAt(points[3 * n]!, points[3 * n + 2]!)
  return surface === null ? 0 : clamp01((surface - (points[3 * n + 1]! - radius)) / (2 * radius))
}

/**
 * Lift and drag on every float point that is in the water, added up to one push for the whole thing. Drag is capped at the impulse
 * that would match the flow within this step, so light sticks follow the water and never overshoot it.
 */
const push = ({ body, floats, mass }: Item, points: Float64Array, water: WaterField, dt: number, wake: boolean): void => {
  const matched = (mass / floats.length) * 0.5
  const [middle, v, spin] = [body.worldCom(), body.linvel(), body.angvel()]
  const [impulse, turn] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }]
  for (let n = 0; n < floats.length; n++) {
    const { volume, radius } = floats[n]!
    const under = underWater(water, points, n, radius)
    if (under === 0) continue
    const flow = water.velocityAt(points[3 * n]!, points[3 * n + 2]!)
    const rx = points[3 * n]! - middle.x
    const ry = points[3 * n + 1]! - middle.y
    const rz = points[3 * n + 2]! - middle.z
    // The point goes along with the thing, and around its middle.
    const dx = flow.x - v.x - (spin.y * rz - spin.z * ry)
    const dy = -v.y - (spin.z * rx - spin.x * rz)
    const dz = flow.z - v.z - (spin.x * ry - spin.y * rx)
    const area = Math.min(0.12, volume / radius) * under
    const drag = Math.min((DRAG * Math.hypot(dx, dy, dz) + VISCOUS) * area * dt, matched)
    const x = dx * drag
    const y = dy * drag + WATER * G * volume * under * dt
    const z = dz * drag
    impulse.x += x
    impulse.y += y
    impulse.z += z
    turn.x += ry * z - rz * y
    turn.y += rz * x - rx * z
    turn.z += rx * y - ry * x
  }
  body.applyImpulse(impulse, wake)
  body.applyTorqueImpulse(turn, wake)
}

/** Further than this from the axis of the world nothing touches the water, however long it is, metres. Half of all things near the player lie there. */
const ASHORE = WORLD.halfZ + 3

/** What the water does to the things in the stream: it carries them, takes them along, or leaves them where they lie. */
export const applyWater = (items: Iterable<Item>, water: WaterField, dt: number): readonly WaterContact[] => {
  const contacts: WaterContact[] = []
  for (const item of items) {
    const { body, floats } = item
    const position = body.translation()
    if (!body.isEnabled() || !body.isDynamic()) continue
    if (Math.abs(position.z) > ASHORE) {
      leaveBerth(item)
      continue
    }
    const rotation = body.rotation()
    const points = pointsOf(item, position, rotation)
    let wetVolume = 0
    let volume = 0
    for (let n = 0; n < floats.length; n++) {
      volume += floats[n]!.volume
      wetVolume += floats[n]!.volume * underWater(water, points, n, floats[n]!.radius)
    }
    const afloat = (WATER * wetVolume) / item.mass > LIFTS
    if (!afloat) leaveBerth(item)
    if (wetVolume === 0) continue
    const submerged = wetVolume / volume
    contacts.push({ itemId: item.id, submerged, afloat, position, speed: length(body.linvel()) })
    // A sleeping body only wakes when the water could move it.
    const wake = afloat && keepsAwake(item, position, rotation, { submerged, ...currentAt(water, points) }, dt)
    if (wake || !body.isSleeping()) push(item, points, water, dt, wake)
  }
  return contacts
}
