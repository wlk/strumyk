import RAPIER from '@dimforge/rapier3d-compat'
import { add, distance, length, normalize, placedBy, quatFromUp, quatFromYaw, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../core/math'
import { sleepsOnWater } from './buoyancy'
import { hasLeft, placeOf, TREMBLING } from './place'
import { Slumber } from './slumber'
import { ITEM_SHAPES, type ItemShape } from '../world/itemShapes'
import { hullCorners } from '../world/shapes'
import type { Area, Ground } from '../world/ground'
import type { Solid as BuiltSolid } from '../world/ruins'
import type { BoulderPlacement, ItemKind } from '../world/layout'
import type { CapsuleSegment, Solid } from '../sim/rasterize'

export const STEP = 1 / 60
const GRAVITY = -9.81

/** What a collider belongs to. */
export type Owner =
  | { readonly type: 'ground' }
  | { readonly type: 'wood' }
  | { readonly type: 'stone' }
  /** Planks in a building: they sound like wood, but nobody climbs onto them like onto a trunk. */
  | { readonly type: 'planks' }
  /** Mud that somebody put on wood or stones. */
  | { readonly type: 'mud' }
  | { readonly type: 'tree'; readonly id: number }
  | { readonly type: 'item'; readonly id: number }

const REST = vec3(0, 0, 0)
const NOT_TURNED = quatFromYaw(0)
const GROUND: Owner = { type: 'ground' }
const MUD: Owner = { type: 'mud' }

const STATIC = 0x0001
const ITEM = 0x0002
const PLAYER = 0x0004
/** Rocks big enough to stand on. */
const STEPPABLE = 0x0008
/** Feet stand on what is to be seen: on the steps of the tower, and not on the slope that carries the player there. */
const BOOT = 0x0010
/** The body on its way. It meets everything that a look of the player does, only that its ground has fewer corners. */
const BODY = 0x0020
const EVERYBODY = ITEM | STEPPABLE | PLAYER | BOOT | BODY
const groups = (member: number, filter: number): number => ((member << 16) | filter) >>> 0
/** Wood that stands fast is a wall for walkers, but it stays a thing that can be kicked and taken. */
const FAST = groups(STATIC | ITEM, EVERYBODY)

export const FILTER = {
  /** Whatever a hand or a thing can touch: not the slopes that are only there for the player. */
  world: groups(ITEM | STEPPABLE, STATIC | ITEM | STEPPABLE),
  solid: groups(ITEM | STEPPABLE, STATIC),
  walk: groups(PLAYER, STATIC | STEPPABLE),
  body: groups(BODY, STATIC | STEPPABLE),
  boots: groups(BOOT, STATIC | STEPPABLE),
  items: groups(0xffff, ITEM | STEPPABLE),
  none: 0,
} as const

/**
 * Kilograms per cubic metre. Logs have lain in the wet forest for years: as dry wood of 620, the old ones in the shallow stream of
 * location 2 floated out of the photo.
 */
const DENSITY: Record<ItemKind, number> = { rock: 2450, stick: 640, branch: 720, log: 800, shovel: 1500, bark: 480, fungus: 520, moss: 260 }
const FRICTION: Record<ItemKind, number> = { rock: 0.85, stick: 0.75, branch: 0.7, log: 0.8, shovel: 0.7, bark: 0.8, fungus: 0.8, moss: 1 }
const BOUNCE: Record<ItemKind, number> = { rock: 0.32, stick: 0.38, branch: 0.12, log: 0.1, shovel: 0.2, bark: 0.15, fungus: 0.3, moss: 0.02 }
/** How fast something that rolls on leaves comes to rest. */
const ROLLING: Record<ItemKind, number> = { rock: 0.6, stick: 0.9, branch: 0.9, log: 2.4, shovel: 0.9, bark: 1.2, fungus: 2.4, moss: 2.4 }
/** The same for something that only trembles on the spot. Much more makes it tremble again. */
const CALMING = 6
/** Things thicker than this, measured from the middle, are stepped onto and not just kicked away, metres. */
const STEP_ON: Record<ItemKind, number> = { rock: 0.1, stick: Infinity, branch: Infinity, log: 0.08, shovel: Infinity, bark: Infinity, fungus: Infinity, moss: Infinity }
/**
 * Things thicker than this carry a boot, though the body does not climb them, metres. A stone of any size does: most are too heavy for
 * a leg to push aside, flat ones as well, and the boots would go right through those.
 */
const UNDERFOOT: Record<ItemKind, number> = { rock: 0, stick: Infinity, branch: Infinity, log: Infinity, shovel: Infinity, bark: Infinity, fungus: Infinity, moss: Infinity }
const TRUNK_BOUNCE = 0.52
/** Stems thinner than this bend aside for a walking player, metres. Stones still bounce off them. */
const BENDING = 0.04
export const bendsAside = ({ radius }: Segment): boolean => radius < BENDING
/** What a part of a building stops when it is not there for everybody. */
const STOPS: Readonly<Record<NonNullable<BuiltSolid['only']>, number>> = { player: PLAYER | BODY, things: ITEM | STEPPABLE | BOOT }
/** Columns of cells per ground collider: only the pieces under a hole are built again. */
export const TILE = 80
/**
 * The body moves on a ground that knows only every second height, along and across. In each step the engine goes several times through all
 * triangles around the body, which took a third of a millisecond, and takes less than half of that now. Nobody is so small that they would feel
 * the difference.
 */
const BODY_GROUND = 2
/**
 * How far ahead contacts are looked for while nobody is there yet, metres. It is a tenth of what the engine does otherwise and halves the
 * time that a thing takes. Sticks fly and roll half as far again with it, so it is not for things that the player moves.
 */
const HASTY = 0.002
/** Not in the last seconds of that time: contacts that are only found afterwards would wake everything. What stays in its place then sleeps. */
const LAST_SECONDS = 0.5
/** A step must have some length for the engine, seconds. */
const NO_TIME = 1e-7
/** Things further away than this along the stream are left alone, metres. */
export const NEARBY = 90

/** How another player has a thing. */
export type Taken = 'carried' | 'pulled'

export interface ItemSpec { readonly id: number; readonly kind: ItemKind; readonly variant: number; readonly scale: number }

/** A point that stands for part of the volume of an item when it is in water. */
export interface FloatPoint { readonly local: Vec3; readonly volume: number; readonly radius: number }

export interface Item extends ItemSpec {
  readonly body: RAPIER.RigidBody
  readonly shape: ItemShape
  readonly mass: number
  readonly floats: readonly FloatPoint[]
  readonly collision: number
}

export interface Impact {
  readonly itemId: number
  readonly other: Owner
  readonly position: Vec3
  /** Change of speed in the hit, m/s. */
  readonly strength: number
}

export interface Segment { readonly a: Vec3; readonly b: Vec3; readonly radius: number }
/** A piece of the trunk of a tree. */
export interface Trunk { readonly id: number; readonly segment: Segment }
export interface RayHit {
  readonly distance: number; readonly point: Vec3; readonly owner: Owner
  /** Away from the surface. Zero for a ray that begins inside of something. */
  readonly normal: Vec3
  /** The piece of trunk that was hit. */
  readonly segment: Segment | null
  /** The collider that was hit. */
  readonly handle: number
}
/** Where a thing that is moved first touches something: after this share of the way, at this point of a surface that looks along `normal`. */
export interface Touch { readonly share: number; readonly point: Vec3; readonly normal: Vec3 }
export interface Bounds { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number }

export const loadRapier = async (): Promise<void> => { await RAPIER.init() }

/** The wood of one piece of a limb, cubic metres. */
const woodVolume = ({ a, b, radius }: CapsuleSegment, size: number): number => Math.PI * radius * radius * distance(b, a) * size ** 3

/**
 * Colliders of a thing that weighs so much per cubic metre. A log weighs what its wood weighs: its capsules reach into each other
 * with their round ends, and weighed whole, short thick firewood was three times too heavy, hardly moved when it was kicked, and sank.
 */
const colliderDescs = (shape: ItemShape, size: number, density: number): readonly RAPIER.ColliderDesc[] => {
  if (shape.kind === 'rock') {
    const points = hullCorners(shape, size).flatMap(({ x, y, z }) => [x, y, z])
    const hull = RAPIER.ColliderDesc.convexHull(new Float32Array(points))
    return [(hull ?? RAPIER.ColliderDesc.ball(shape.radii.y * size)).setDensity(density)]
  }
  return shape.capsules.map((capsule) => {
    const [p, q] = [scale(capsule.a, size), scale(capsule.b, size)]
    const axis = sub(q, p)
    const mid = scale(add(p, q), 0.5)
    const desc = RAPIER.ColliderDesc.capsule(length(axis) / 2, capsule.radius * size)
      .setTranslation(mid.x, mid.y, mid.z)
      .setRotation(quatFromUp(normalize(axis)))
    // Thin wood keeps its round ends, a tenth more for most of it: hands, wrists and throws are made for that weight.
    return shape.kind === 'log' ? desc.setMass(density * woodVolume(capsule, size)) : desc.setDensity(density)
  })
}

/**
 * A stone thinner than `below` times its width is flat. The water finds it at four points, `out` of the way from its middle to its rim.
 * With one point in the middle it came down on its edge in the shallow stream, and the water never noticed.
 */
const FLAT = { below: 0.45, out: 0.65 } as const

const lumpPoints = (r: Vec3): readonly FloatPoint[] => {
  const volume = 4.19 * r.x * r.y * r.z * 0.8
  if (r.y > FLAT.below * Math.min(r.x, r.z)) return [{ local: vec3(0, 0, 0), volume, radius: r.y }]
  const [x, z] = [r.x * FLAT.out, r.z * FLAT.out]
  return [vec3(x, 0, 0), vec3(-x, 0, 0), vec3(0, 0, z), vec3(0, 0, -z)].map((local) => ({ local, volume: volume / 4, radius: r.y }))
}

const floatPoints = (shape: ItemShape, size: number): readonly FloatPoint[] => {
  if (shape.kind === 'rock') return lumpPoints(scale(shape.radii, size))
  return shape.capsules.flatMap((capsule) => {
    const { a, b, radius } = capsule
    const volume = woodVolume(capsule, size)
    return [0.25, 0.75].map((t) => ({ local: scale(add(scale(a, 1 - t), scale(b, t)), size), volume: volume / 2, radius: radius * size }))
  })
}

/** Mud has no edges: this share of its thickness is rounded, and it is a little narrower than it looks. */
const MUD_SHAPE = { round: 0.6, wide: 0.85 } as const
export const mudDesc = (wide: number, thick: number): RAPIER.ColliderDesc => {
  const border = thick * MUD_SHAPE.round
  return RAPIER.ColliderDesc.roundCylinder(thick - border, Math.max(0.01, wide * MUD_SHAPE.wide - border), border)
}

/** Thin layer over Rapier that speaks in terms of the game: ground, trees, wood and items. */
export class PhysicsWorld {
  readonly rapier = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 })
  readonly items = new Map<number, Item>()
  private readonly events = new RAPIER.EventQueue(true)
  private readonly owners = new Map<number, Owner>()
  private readonly capsules = new Map<number, Segment>()
  private readonly tiles = new Map<number, readonly RAPIER.Collider[]>()
  private impacts: Impact[] = []
  private close: readonly Item[] | null = null
  /** Things in the hands of another player: carried, or pulled along the ground. */
  private readonly taken = new Map<number, { readonly how: Taken; readonly by: number }>()
  private readonly slumber = new Slumber(this.rapier, this.items, () => this.look())
  /** Things that another player moves at the moment: what happens to them is theirs to tell. */
  readonly led = new Set<number>()

  constructor() { this.rapier.timestep = STEP }

  addGround(height: (x: number, z: number) => number, bounds: Bounds, cell: number): void {
    const nx = Math.round((bounds.maxX - bounds.minX) / cell)
    const nz = Math.round((bounds.maxZ - bounds.minZ) / cell)
    // Rapier: rows run along z, columns along x, stored column by column.
    const heights = new Float32Array((nx + 1) * (nz + 1))
    for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) {
      heights[i * (nz + 1) + k] = height(bounds.minX + i * cell, bounds.minZ + k * cell)
    }
    const desc = RAPIER.ColliderDesc.heightfield(nz, nx, heights, { x: nx * cell, y: 1, z: nz * cell })
      .setTranslation((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2)
      .setFriction(0.95)
      .setCollisionGroups(groups(STATIC, EVERYBODY))
    this.owners.set(this.rapier.createCollider(desc).handle, GROUND)
  }

  /** Colliders of the ground are replaced where somebody digs. */
  followGround(ground: Ground): void {
    ground.onChange((area) => {
      for (let n = Math.max(0, Math.floor((area.i0 - 1) / TILE)); n <= Math.floor(area.i1 / TILE); n++) {
        const old = this.tiles.get(n)
        if (!old) continue
        for (const collider of old) {
          this.owners.delete(collider.handle)
          this.rapier.removeCollider(collider, true)
        }
        this.addGroundTile(ground, n)
      }
      this.liftBuried(ground, area)
    })
  }

  /** Ground that can be dug: one tile of the shared height grid. */
  addGroundTile(ground: Ground, n: number): void {
    ground.prepare(n * TILE, (n + 1) * TILE + 1)
    this.tiles.set(n, this.buildTile(ground, n))
  }

  /** The ground of one tile: for things and feet as it is, and for the body with fewer corners. */
  private buildTile(ground: Ground, n: number): readonly RAPIER.Collider[] {
    return [this.buildGround(ground, n, 1, EVERYBODY & ~BODY), this.buildGround(ground, n, BODY_GROUND, BODY)]
  }

  /** `every`: how many cells of the ground lie between two corners. The last column of a tile is the first one of the next. */
  private buildGround(ground: Ground, n: number, every: number, whom: number): RAPIER.Collider {
    const { cell, minX, minZ, nx, nz } = ground
    const first = n * TILE
    const [columns, rows, size] = [Math.ceil(Math.min(TILE, nx - 1 - first) / every), Math.ceil((nz - 1) / every), every * cell]
    // The last corner may be one cell further out than the grid goes.
    const heightOf = (i: number, k: number): number => (i < nx && k < nz ? ground.cellHeight(i * nz + k) : ground.heightAt(minX + (i + 0.5) * cell, minZ + (k + 0.5) * cell))
    // Rapier: rows run along z, columns along x, stored column by column.
    const heights = new Float32Array((columns + 1) * (rows + 1))
    for (let i = 0, at = 0; i <= columns; i++) for (let k = 0; k <= rows; k++) heights[at++] = heightOf(first + i * every, k * every)
    const desc = RAPIER.ColliderDesc.heightfield(rows, columns, heights, { x: columns * size, y: 1, z: rows * size })
      .setTranslation(minX + (first + 0.5) * cell + (columns * size) / 2, 0, minZ + cell / 2 + (rows * size) / 2)
      .setFriction(0.95)
      .setCollisionGroups(groups(STATIC, whom))
    const collider = this.rapier.createCollider(desc)
    this.owners.set(collider.handle, GROUND)
    return collider
  }

  /** Soil thrown over a stone lifts it instead of swallowing it. */
  private liftBuried(ground: Ground, area: Area): void {
    const { minX, minZ, cell } = ground
    for (const { body } of this.items.values()) {
      const p = body.translation()
      const [i, k] = [Math.floor((p.x - minX) / cell), Math.floor((p.z - minZ) / cell)]
      if (!body.isEnabled() || !body.isDynamic() || i < area.i0 || i > area.i1 || k < area.k0 || k > area.k1) continue
      const floor = ground.heightAt(p.x, p.z)
      if (p.y < floor) body.setTranslation(vec3(p.x, floor + 0.06, p.z), true)
      else body.wakeUp()
    }
  }

  addBoulder({ variant, x, y, z, yaw, scale: size }: BoulderPlacement): void {
    const [desc] = colliderDescs(ITEM_SHAPES.rock[variant]!, size, DENSITY.rock)
    desc!.setTranslation(x, y, z).setRotation(quatFromYaw(yaw)).setFriction(0.8).setRestitution(0.3)
      .setCollisionGroups(groups(STATIC, EVERYBODY))
    this.owners.set(this.rapier.createCollider(desc!).handle, { type: 'stone' })
  }

  /** Walls, stairs and floors. They stand so far from the stream that no flood reaches them, so the water does not know them. */
  addRuins(solids: readonly BuiltSolid[]): void {
    for (const { center, half, rotation, material, only } of solids) {
      const desc = RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(center.x, center.y, center.z).setRotation(rotation)
        .setFriction(0.8).setRestitution(material === 'planks' ? 0.3 : 0.15).setCollisionGroups(groups(STATIC, only ? STOPS[only] : EVERYBODY))
      this.owners.set(this.rapier.createCollider(desc).handle, { type: material })
    }
  }

  /** Things close enough to the player to be moved by water and hands; all of them until somebody calls gather. */
  get nearby(): Iterable<Item> { return this.close ?? this.items.values() }

  /** Choose them anew. What is left behind stays where it is, and what lay still there still does when the player comes back. */
  gather(x: number): void {
    this.slumber.comeToLie()
    const isNear = (body: RAPIER.RigidBody): boolean => Math.abs(body.translation().x - x) < NEARBY
    const left: RAPIER.RigidBody[] = []
    // The engine still counts those that fell asleep since the last step.
    this.rapier.forEachActiveRigidBody((body) => { if (!body.isSleeping() && !isNear(body)) left.push(body) })
    const goingOn = new Set(this.slumber.interrupt(left).map(({ handle }) => handle))
    this.close = [...this.items.values()].filter(({ body }) => isNear(body) || goingOn.has(body.handle))
    this.slumber.goOn(this.close)
  }

  /** Whether a thing lies still for good, and not only because nobody is near, or because the water holds it there. */
  isAtRest(item: Item): boolean { return this.slumber.isAtRest(item) && !sleepsOnWater(item) }

  /** Let things fall asleep that do not move any more, except those that touch something that does. */
  rest(items: readonly Item[]): void { this.slumber.rest(items) }

  /** Hold back the spin of something that trembles on the spot, until it is let go again. */
  holdSpin({ body, kind }: Item, hold: boolean): void { body.setAngularDamping(hold ? CALMING : ROLLING[kind]) }

  /** Things in the backpack leave the world until they are taken out. */
  setStored(item: Item, stored: boolean): void {
    item.body.setEnabled(!stored)
    if (!stored && this.close && !this.close.includes(item)) this.close = [...this.close, item]
  }

  /**
   * Another player has the thing, or has let go of it. Carried, it goes where they carry it and touches nothing, like in
   * one's own hands. Pulled, it stays a thing of the world, but nobody else can take it. `by`: the number of that player.
   */
  setTaken(item: Item, how: Taken | null, by = 0): void {
    const before = this.taken.get(item.id)?.how ?? null
    if (how) this.taken.set(item.id, { how, by })
    else this.taken.delete(item.id)
    if ((how === 'carried') === (before === 'carried')) return
    item.body.setBodyType(how === 'carried' ? RAPIER.RigidBodyType.KinematicPositionBased : RAPIER.RigidBodyType.Dynamic, true)
    this.setItemCollisions(item, how !== 'carried')
  }

  /**
   * Somebody stood the thing up, or mud holds it: it stays in its place until it is taken, hit, or loses its hold. The shovel in its
   * hiding place does not count: it is only stuck in the soil.
   */
  setFast(item: Item, fast: boolean): void {
    if (item.body.isFixed() === fast) return
    item.body.setBodyType(fast ? RAPIER.RigidBodyType.Fixed : RAPIER.RigidBodyType.Dynamic, !fast)
    if (item.kind === 'shovel') return
    for (let i = 0; i < item.body.numColliders(); i++) item.body.collider(i).setCollisionGroups(fast ? FAST : item.collision)
  }
  isFast({ body, kind }: Item): boolean { return kind !== 'shovel' && body.isFixed() }

  /** A lump of mud. Returns the handle of its collider, for `removeMud`. */
  addMud({ at, rotation, wide, thick }: { readonly at: Vec3; readonly rotation: Quat; readonly wide: number; readonly thick: number }): number {
    const { handle } = this.rapier.createCollider(mudDesc(wide, thick).setTranslation(at.x, at.y, at.z).setRotation(rotation).setFriction(0.95).setCollisionGroups(groups(STATIC, EVERYBODY)))
    this.owners.set(handle, MUD)
    return handle
  }

  /** What lay on it falls. */
  removeMud(handle: number): void {
    this.owners.delete(handle)
    this.rapier.removeCollider(this.rapier.getCollider(handle), true)
  }

  isTaken(id: number): boolean { return this.taken.has(id) }
  isCarried(id: number): boolean { return this.taken.get(id)?.how === 'carried' }
  /** The player who carries a thing, or null. */
  carrierOf(id: number): number | null { return this.isCarried(id) ? this.taken.get(id)!.by : null }

  /** Give the memory of the physics engine back: it is not freed with the rest of the page's memory. */
  dispose(): void {
    this.events.free()
    this.rapier.free()
  }

  addCapsule(a: Vec3, b: Vec3, radius: number, owner: Owner): void {
    const axis = sub(b, a)
    const mid = scale(add(a, b), 0.5)
    const desc = RAPIER.ColliderDesc.capsule(length(axis) / 2, radius)
      .setTranslation(mid.x, mid.y, mid.z)
      .setRotation(quatFromUp(normalize(axis)))
      .setFriction(0.6)
      .setRestitution(TRUNK_BOUNCE)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
      .setCollisionGroups(groups(STATIC, bendsAside({ a, b, radius }) ? ITEM | STEPPABLE : EVERYBODY))
    const { handle } = this.rapier.createCollider(desc)
    this.owners.set(handle, owner)
    this.capsules.set(handle, { a, b, radius })
  }

  addItem(spec: ItemSpec, position: Vec3, rotation: Quat): Item {
    const shape = ITEM_SHAPES[spec.kind][spec.variant]
    if (!shape) throw new Error(`Unknown ${spec.kind} variant ${spec.variant}`)
    const body = this.rapier.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z).setRotation(rotation)
        .setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(ROLLING[spec.kind]),
    )
    const collision = collisionOf(spec.kind, halfThickness(shape) * spec.scale)
    const colliders = colliderDescs(shape, spec.scale, DENSITY[spec.kind]).map((desc) =>
      this.rapier.createCollider(
        desc.setFriction(FRICTION[spec.kind]).setRestitution(BOUNCE[spec.kind])
          .setCollisionGroups(collision).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS),
        body,
      ))
    const mass = body.mass()
    for (const collider of colliders) {
      collider.setContactForceEventThreshold(mass * 45)
      this.owners.set(collider.handle, { type: 'item', id: spec.id })
    }
    const item: Item = { ...spec, body, shape, mass, floats: floatPoints(shape, spec.scale), collision }
    this.items.set(spec.id, item)
    return item
  }

  /** A thing of an earlier walk, where it lay or stood then. */
  addLying(spec: ItemSpec, { position, rotation, awake, fast }: { readonly position: Vec3; readonly rotation: Quat; readonly awake: boolean; readonly fast: boolean }): void {
    const item = this.addItem(spec, position, rotation)
    this.layStill(item, position, rotation, awake)
    if (fast) this.setFast(item, true)
  }

  /** Put a thing where it lay, to rest there. One that was `onItsWay` then goes on as soon as the player is near. */
  layStill(item: Item, position: Vec3, rotation: Quat, onItsWay = false): void { this.slumber.layStill(item, position, rotation, onItsWay) }

  /** What was laid down comes to rest there. This happens in the next step at the latest, but the water must not push it before. */
  comeToLie(): void { this.slumber.comeToLie() }

  /** Whatever slept there lies on the new ground and against the new walls from now on. */
  groundAppeared(minX: number, maxX: number): void { this.slumber.groundAppeared(minX, maxX) }

  /** Let things come to rest before anybody sees or hears them: with their spin held back they do so sooner. */
  settle(seconds: number): void {
    this.slumber.comeToLie()
    const { integrationParameters } = this.rapier
    const items = [...this.items.values()]
    const usual = integrationParameters.normalizedPredictionDistance
    for (const item of items) this.holdSpin(item, true)
    integrationParameters.normalizedPredictionDistance = HASTY
    for (let t = LAST_SECONDS; t < seconds; t += STEP) this.stepPipeline()
    integrationParameters.normalizedPredictionDistance = usual
    const awake = items.filter(({ body }) => body.isEnabled() && body.isDynamic() && !body.isSleeping()).map((item) => ({ item, before: placeOf(item) }))
    for (let t = Math.max(0, LAST_SECONDS - seconds); t < LAST_SECONDS; t += STEP) this.stepPipeline()
    this.events.clear()
    for (const item of items) this.holdSpin(item, false)
    this.slumber.rest(awake.flatMap(({ item, before }) => (hasLeft(before, item.body.translation(), item.body.rotation(), TREMBLING) ? [] : [item])))
  }

  step(): void {
    this.slumber.comeToLie()
    const before = new Map<number, Vec3>()
    this.rapier.forEachActiveRigidBody((body) => before.set(body.handle, body.linvel()))
    this.stepPipeline()
    this.events.drainContactForceEvents((event) => {
      const pair = [this.ownerOf(event.collider1()), this.ownerOf(event.collider2())] as const
      const force = event.totalForceMagnitude()
      pair.forEach((owner, index) => {
        if (owner.type !== 'item') return
        const item = this.items.get(owner.id)
        if (!item) return
        const p = item.body.translation()
        // Something squeezed between two others feels great forces that cancel out. A hit changes its speed.
        const change = distance(item.body.linvel(), before.get(item.body.handle) ?? REST)
        this.impacts.push({
          itemId: item.id, other: pair[1 - index]!, position: vec3(p.x, p.y, p.z), strength: Math.min(change, (force * STEP) / item.mass),
        })
      })
    })
  }

  /**
   * What World.step of the library does, without its second half: looking through all bodies and colliders for some that
   * appeared or vanished during the step. That only happens with soft bodies, and takes longer than the step itself.
   */
  private stepPipeline(): void {
    this.slumber.watch()
    const w = this.rapier
    w.physicsPipeline.step(
      w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver, this.events,
    )
  }

  /** A step in which no time passes, and nobody is hit. */
  private look(): void {
    this.rapier.timestep = NO_TIME
    this.stepPipeline()
    this.rapier.timestep = STEP
    this.events.clear()
  }

  /** Hits since the last call. */
  takeImpacts(): readonly Impact[] {
    const taken = this.impacts
    this.impacts = []
    return taken
  }

  ownerOf(handle: number): Owner { return this.owners.get(handle) ?? GROUND }

  /** `passes` lets the ray go on through some pieces of wood, by their shape: twigs do not hide what is behind them. */
  castRay(origin: Vec3, direction: Vec3, reach: number, filter: number = FILTER.world, passes?: (piece: Segment) => boolean): RayHit | null {
    const stops = passes && (({ handle }: RAPIER.Collider): boolean => { const piece = this.capsules.get(handle); return !piece || !passes(piece) })
    const hit = this.rapier.castRayAndGetNormal(new RAPIER.Ray(origin, direction), reach, true, undefined, filter, undefined, undefined, stops)
    return hit && {
      distance: hit.timeOfImpact, point: add(origin, scale(direction, hit.timeOfImpact)), normal: hit.normal, owner: this.ownerOf(hit.collider.handle), segment: this.capsules.get(hit.collider.handle) ?? null,
      handle: hit.collider.handle,
    }
  }

  /**
   * How far a thing gets on its way before it touches something, if it does not turn. The share is 0 also where it does not fit in the
   * beginning. Null if nothing is in the way.
   */
  firstTouch({ body }: Item, { position, rotation }: { readonly position: Vec3; readonly rotation: Quat }, way: Vec3): Touch | null {
    let touch: Touch | null = null
    for (let i = 0; i < body.numColliders(); i++) {
      const collider = body.collider(i)
      const at = add(position, rotate(rotation, collider.translationWrtParent() ?? REST))
      const turn = quatMultiply(rotation, collider.rotationWrtParent() ?? NOT_TURNED)
      const hit = this.rapier.castShape(at, turn, way, collider.shape, 0, touch?.share ?? 1, true, undefined, FILTER.world, undefined, body)
      if (hit && hit.time_of_impact < (touch?.share ?? Infinity)) touch = { share: hit.time_of_impact, point: hit.witness1, normal: hit.normal1 }
    }
    return touch
  }

  /** Trunks in a box around a point, and some just outside of it. `half`: from the middle of the box to its sides, metres. */
  trunksAround(center: Vec3, half: Vec3): readonly Trunk[] {
    const found: Trunk[] = []
    this.rapier.collidersWithAabbIntersectingAabb(center, half, ({ handle }) => {
      const [owner, segment] = [this.ownerOf(handle), this.capsules.get(handle)]
      if (owner.type === 'tree' && segment) found.push({ id: owner.id, segment })
      return true
    })
    return found
  }

  setItemCollisions(item: Item, enabled: boolean): void {
    for (let i = 0; i < item.body.numColliders(); i++) item.body.collider(i).setCollisionGroups(enabled ? item.collision : FILTER.none)
  }

  /** World position of a point given in the item's own space. */
  toWorld(item: Item, local: Vec3): Vec3 {
    return add(item.body.translation(), rotate(item.body.rotation(), local))
  }
}

/** The player steps onto the thickest things, only the boots stand on lower ones, and the smallest are shoved aside. */
const collisionOf = (kind: ItemKind, thickness: number): number => {
  if (thickness > STEP_ON[kind]) return groups(STEPPABLE, STATIC | EVERYBODY)
  return thickness > UNDERFOOT[kind] ? groups(STEPPABLE, STATIC | ITEM | STEPPABLE | BOOT) : groups(ITEM, STATIC | ITEM | STEPPABLE)
}

const halfThickness = (shape: ItemShape): number => (shape.kind === 'rock' ? shape.radii.y : Math.max(...shape.capsules.map(({ radius }) => radius)))

/** The item as the water solver sees it. */
export const solidOf = (item: Item): Solid => {
  const position = item.body.translation()
  const rotation = item.body.rotation()
  if (item.shape.kind === 'rock') {
    return { kind: 'ellipsoid', center: position, rotation, radii: scale(item.shape.radii, item.scale), solidity: 0.97 }
  }
  const place = placedBy(position, rotation, item.scale)
  return {
    kind: 'capsules', solidity: 0.86,
    segments: item.shape.capsules.map(({ a, b, radius }) => ({ a: place(a), b: place(b), radius: radius * item.scale })),
  }
}
