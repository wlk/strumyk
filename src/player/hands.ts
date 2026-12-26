import RAPIER from '@dimforge/rapier3d-compat'
import { add, clamp, cross, dot, length, lerp, normalize, quatFromYaw, quatMultiply, rotate, scale, smoothstep, sub, vec3, type Quat, type Vec3 } from '../core/math'
import { FILTER, type Item, type PhysicsWorld } from '../physics/physicsWorld'

export interface View { readonly eye: Vec3; readonly direction: Vec3 }

export type AimTarget =
  | { readonly type: 'item'; readonly id: number; readonly point: Vec3 }
  | { readonly type: 'tree'; readonly id: number; readonly point: Vec3 }

export type HandState =
  | { readonly mode: 'empty' }
  | { readonly mode: 'holding'; readonly itemId: number }
  | { readonly mode: 'dragging'; readonly itemId: number; readonly anchor: Vec3 }

const EMPTY: HandState = Object.freeze({ mode: 'empty' })
const REACH = 2.7
const TREE_REACH = 2.1
/** Small sticks are hard to hit exactly: accept items this close to the crosshair. */
const AIM_CONE = Math.cos((11 * Math.PI) / 180)

export const THROW = {
  /** Release speed for a mass in kilograms and a charge of 0..1. */
  speed: (mass: number, charge: number): number =>
    lerp(0.25, 1, clamp(charge, 0, 1)) * clamp(17 / (1 + mass * 0.16), 2.6, 16),
  chargeSeconds: 0.9,
} as const

/** Spring that pulls a dragged branch, tuned per kilogram so light and heavy ones feel alike. */
const DRAG = { stiffness: 62, damping: 13, maxForce: 300, breakAt: 2.6 } as const

/** The blade is turned a little toward the player's face. */
const SHOVEL_ROLL = 0.55
/** One stroke of the shovel. */
export const STROKE_SECONDS = 0.5
/** A blow with a stick or a rock: drawn back, then down. It lands halfway. */
export const SWING_SECONDS = 0.42
/** Sticks point forward and a little up, like something held by one end. */
const STICK_GRIP: Quat = { x: 0.09, y: 0.6, z: 0.12, w: 0.78 }

/** Throws fly to the point under the crosshair, not beside it. */
const AIM_RANGE = 30
const NEAREST_AIM = 2

const turn = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2)
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) }
}

const inverse = ({ x, y, z, w }: Quat): Quat => ({ x: -x, y: -y, z: -z, w })
const yawOf = ({ direction }: View): number => Math.atan2(-direction.x, -direction.z)

/** How a thing is held, as seen by the player: the side that lay on top stays on top, with its snow and moss. */
const gripFor = (item: Item, view: View): Quat => {
  const lain = item.body.rotation()
  if (item.shape.kind === 'rock') return quatMultiply(inverse(quatFromYaw(yawOf(view))), lain)
  // A stick can only be rolled about its length.
  const top = rotate(inverse(lain), vec3(0, 1, 0))
  const wanted = rotate(inverse(STICK_GRIP), vec3(0, 1, 0))
  return quatMultiply(STICK_GRIP, turn(vec3(1, 0, 0), Math.atan2(wanted.z, wanted.y) - Math.atan2(top.z, top.y)))
}

const rightOf = (direction: Vec3): Vec3 => normalize(cross(direction, vec3(0, 1, 0)))

/** What the player's hands do: aim, carry, throw and drag. */
export class Hands {
  private current: HandState = EMPTY
  private grip: Quat | null = null
  /** Seconds left of the current shovel stroke. */
  private stroke = 0
  /** Seconds left of a blow. */
  private swing = 0

  constructor(private readonly world: PhysicsWorld) {}

  get state(): HandState { return this.current }

  get item(): Item | null {
    return this.current.mode === 'empty' ? null : (this.world.items.get(this.current.itemId) ?? null)
  }

  /** The thing that would react to the action key. */
  aim({ eye, direction }: View): AimTarget | null {
    const hit = this.world.castRay(eye, direction, REACH)
    if (hit?.owner.type === 'item') return { type: 'item', id: hit.owner.id, point: hit.point }
    const near = this.nearestInCone(eye, direction)
    if (near) return near
    return hit?.owner.type === 'tree' && hit.distance < TREE_REACH ? { type: 'tree', id: hit.owner.id, point: hit.point } : null
  }

  private nearestInCone(eye: Vec3, direction: Vec3): AimTarget | null {
    let best: { score: number; id: number; point: Vec3 } | null = null
    for (const item of this.world.nearby) {
      if (!item.body.isEnabled() || item.id === this.item?.id) continue
      const p = item.body.translation()
      if (Math.abs(p.x - eye.x) > 5 || Math.abs(p.z - eye.z) > 5) continue
      for (const float of item.floats) {
        const point = this.world.toWorld(item, float.local)
        const offset = sub(point, eye)
        const distance = length(offset)
        const facing = dot(offset, direction) / Math.max(distance, 1e-6)
        if (distance > REACH || facing < AIM_CONE || (best && facing <= best.score)) continue
        best = { score: facing, id: item.id, point }
      }
    }
    if (!best) return null
    const offset = sub(best.point, eye)
    const wall = this.world.castRay(eye, normalize(offset), Math.max(0.05, length(offset) - 0.15), FILTER.solid)
    return wall ? null : { type: 'item', id: best.id, point: best.point }
  }

  /** Pick up a rock or a stick, or grab a branch or a log at the given world point. */
  take(id: number, point?: Vec3): 'held' | 'dragging' | null {
    const item = this.world.items.get(id)
    if (!item || this.current.mode !== 'empty') return null
    if (item.kind === 'branch' || item.kind === 'log') {
      const inverse = item.body.rotation()
      const local = rotate(
        { x: -inverse.x, y: -inverse.y, z: -inverse.z, w: inverse.w },
        sub(point ?? item.body.translation(), item.body.translation()),
      )
      item.body.wakeUp()
      this.current = { mode: 'dragging', itemId: id, anchor: local }
      return 'dragging'
    }
    item.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true)
    this.world.setItemCollisions(item, false)
    this.current = { mode: 'holding', itemId: id }
    this.grip = null
    return 'held'
  }

  /** Play the digging movement. */
  startStroke(): void { this.stroke = STROKE_SECONDS }
  get isStroking(): boolean { return this.stroke > 0 }
  startSwing(): void { this.swing = SWING_SECONDS }
  get isSwinging(): boolean { return this.swing > 0 }

  /** Empty the hands without dropping anything: the thing goes into the backpack. */
  putAway(): Item | null {
    const { item } = this
    if (!item || this.current.mode !== 'holding') return null
    this.current = EMPTY
    // Also in the middle of a blow it goes in the way it is held.
    if (this.grip) item.body.setRotation(this.grip, false)
    this.world.setStored(item, true)
    return item
  }

  /** Speed factor for the player while carrying or dragging. */
  slowdown(): number {
    const item = this.item
    if (!item) return 1
    return this.current.mode === 'dragging' ? clamp(1 / (1 + item.mass * 0.09), 0.38, 0.86) : clamp(1 - item.mass * 0.014, 0.6, 1)
  }

  step(view: View, dt: number): void {
    this.stroke = Math.max(0, this.stroke - dt)
    this.swing = Math.max(0, this.swing - dt)
    const item = this.item
    if (!item) return
    if (this.current.mode === 'holding') this.carry(item, view)
    else if (this.current.mode === 'dragging') this.drag(item, this.current.anchor, view, dt)
  }

  private handPosition(item: Item, { eye, direction }: View): Vec3 {
    const size = item.shape.kind === 'rock' ? item.shape.radii.x * item.scale : 0.12
    return add(eye, add(scale(direction, 0.5 + size), add(scale(rightOf(direction), 0.2), vec3(0, -0.24 - size * 0.4, 0))))
  }

  /** Held low on the right with the blade ahead, always in the same place of the picture. */
  private carryShovel(item: Item, { eye, direction }: View): void {
    // Down into the soil, then up again with the load.
    const push = this.stroke > 0 ? Math.sin((1 - this.stroke / STROKE_SECONDS) * Math.PI) : 0
    const right = rightOf(direction)
    const up = cross(right, direction)
    const reach = add(scale(direction, 0.8 + push * 0.3), add(scale(right, 0.33 - push * 0.18), scale(up, -0.4 - push * 0.06)))
    const yaw = Math.atan2(-direction.x, -direction.z)
    const tilt = Math.asin(clamp(direction.y, -1, 1)) - 0.28 - push * 0.32
    const facing = quatMultiply(turn(vec3(0, 1, 0), yaw + 0.22), quatMultiply(turn(vec3(1, 0, 0), tilt), turn(vec3(0, 0, 1), SHOVEL_ROLL)))
    item.body.setNextKinematicTranslation(add(eye, reach))
    item.body.setNextKinematicRotation(quatMultiply(facing, turn(vec3(0, 1, 0), Math.PI / 2)))
  }

  private carry(item: Item, view: View): void {
    if (item.kind === 'shovel') {
      this.carryShovel(item, view)
      return
    }
    const target = this.handPosition(item, view)
    this.grip ??= gripFor(item, view)
    const phase = this.swing > 0 ? 1 - this.swing / SWING_SECONDS : 0
    const raised = smoothstep(0, 0.3, phase) * (1 - smoothstep(0.3, 0.5, phase))
    const struck = smoothstep(0.3, 0.5, phase) * (1 - smoothstep(0.6, 1, phase))
    const move = add(scale(view.direction, 0.5 * struck - 0.12 * raised), vec3(0, 0.26 * raised - 0.06 * struck, 0))
    const arc = turn(rightOf(view.direction), 0.75 * raised - 0.95 * struck)
    item.body.setNextKinematicTranslation(add(target, move))
    item.body.setNextKinematicRotation(quatMultiply(arc, quatMultiply(quatFromYaw(yawOf(view)), this.grip)))
  }

  private drag(item: Item, anchor: Vec3, view: View, dt: number): void {
    const flat = normalize(vec3(view.direction.x, 0, view.direction.z))
    const hand = add(view.eye, add(scale(flat, 0.75), vec3(0, -0.85, 0)))
    const at = this.world.toWorld(item, anchor)
    const stretch = sub(hand, at)
    if (length(stretch) > DRAG.breakAt) {
      this.current = EMPTY
      return
    }
    const velocity = item.body.velocityAtPoint(at)
    const pull = add(scale(stretch, DRAG.stiffness * item.mass), scale(velocity, -DRAG.damping * item.mass))
    const limit = Math.min(DRAG.maxForce, item.mass * 60)
    const force = length(pull) > limit ? scale(normalize(pull), limit) : pull
    item.body.applyImpulseAtPoint(scale(force, dt), at, true)
  }

  /** Let go softly. Returns the item id, if there was one. */
  drop(view: View): number | null { return this.release(view, vec3(0, 0, 0)) }

  /** Throw the held item, or drop a dragged branch. */
  throwHeld(view: View, charge: number, carried: Vec3 = vec3(0, 0, 0)): number | null {
    const item = this.item
    if (!item || this.current.mode !== 'holding') return this.drop(view)
    const hit = this.world.castRay(view.eye, view.direction, AIM_RANGE)
    const target = add(view.eye, scale(view.direction, Math.max(NEAREST_AIM, hit?.distance ?? AIM_RANGE)))
    const aim = normalize(add(normalize(sub(target, this.handPosition(item, view))), vec3(0, 0.07, 0)))
    return this.release(view, add(scale(aim, THROW.speed(item.mass, charge)), scale(vec3(carried.x, 0, carried.z), 0.7)), charge)
  }

  private release(view: View, velocity: Vec3, spin = 0): number | null {
    const item = this.item
    const wasHolding = this.current.mode === 'holding'
    this.current = EMPTY
    if (!item) return null
    if (wasHolding) this.setFree(item, view, velocity, spin)
    return item.id
  }

  /** Put a thing into the world in front of the player. */
  setFree(item: Item, view: View, velocity: Vec3 = vec3(0, 0, 0), spin = 0): void {
    const position = this.safeRelease(item, view)
    item.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
    this.world.setItemCollisions(item, true)
    item.body.setTranslation(position, true)
    item.body.setLinvel(velocity, true)
    const turns = item.kind === 'stick' ? -11 * spin : -5 * spin
    item.body.setAngvel(scale(rightOf(view.direction), turns), true)
  }

  /** Keep the item on the player's side of any trunk between eye and hand. */
  private safeRelease(item: Item, view: View): Vec3 {
    const hand = this.handPosition(item, view)
    const offset = sub(hand, view.eye)
    const distance = length(offset)
    const direction = normalize(offset)
    const size = item.shape.kind === 'rock' ? Math.max(item.shape.radii.x, item.shape.radii.z) * item.scale : 0.06
    const wall = this.world.castRay(view.eye, direction, distance + size, FILTER.solid)
    // Also look straight ahead: the item flies along the view, not along the arm.
    const ahead = this.world.castRay(view.eye, view.direction, distance + size, FILTER.solid)
    const free = Math.min(wall?.distance ?? Infinity, ahead?.distance ?? Infinity) - size - 0.04
    return free >= distance ? hand : add(view.eye, scale(direction, Math.max(0, free)))
  }
}
