import RAPIER from '@dimforge/rapier3d-compat'
import { approachEnvironment, targetEnvironment, type EnvironmentState } from '../config/environment'
import { insectsIn, type InsectKind, type Voice } from '../config/fauna'
import type { Season, Settings } from '../config/settings'
import { add, dot, length, normalize, quatFromYaw, quatMultiply, scale, smoothstep, vec3, type Vec3 } from '../core/math'
import { createRandom } from '../core/random'
import { applyWater, type WaterField } from '../physics/buoyancy'
import { PhysicsWorld, STEP, type Impact, type ItemSpec } from '../physics/physicsWorld'
import { weightOf, BACKPACK } from '../player/backpack'
import type { Hands, View } from '../player/hands'
import { eyesAt } from '../player/head'
import { Player, SPEED, type MoveIntent, type Pace } from '../player/player'
import { Steps } from '../player/steps'
import type { Stride, Sway } from '../player/sway'
import { BootMarks } from '../sim/bootMarks'
import { Habitat } from '../sim/fauna/habitat'
import { sightThrough } from '../sim/fauna/watcher'
import { Wildlife } from '../sim/fauna/wildlife'
import { SEATS, startle } from '../sim/jackdaws'
import { Forest } from '../sim/forest'
import { SnowCaps } from '../sim/snowCaps'
import type { Solid } from '../sim/rasterize'
import { looseDepth } from '../sim/litter/looseDepth'
import { fall, spatter, splashStrength, type Drop, type FloorAt } from '../sim/spatter'
import { StreamWater } from '../sim/streamWater'
import { Silt } from '../sim/silt'
import { FAR } from '../sim/waterSim'
import { splatter, WetMarks } from '../sim/wetMarks'
import { DIG, Ground, type Current } from '../world/ground'
import { ITEM_SHAPES } from '../world/itemShapes'
import { daylightAt, isSheltered } from '../world/daylight'
import { discover, LANDMARKS, SHOVEL_ID, shovelLandmark, type Landmark } from '../world/landmarks'
import type { BoulderPlacement, Layout } from '../world/layout'
import { START } from '../world/places'
import { NO_SIGHTS, seeSights, type Sight } from '../world/sights'
import { distanceToWalls } from '../world/site'
import { WORLD, zAt } from '../world/stream'
import { SPECIES } from '../world/treeSkeleton'
import { IceSheet } from '../sim/iceSheet'
import { branchOnRay, CROWN } from '../world/branches'
import { TreeIndex } from '../world/woods'
import { Legs } from '../player/legs'
import { Companions } from './companions'
import { Footwork, type FootDeed, type FootworkEvent, type IceEvent, type LeavesEvent } from './footwork'
import { Gear, type GearEvent, type Strike } from './gear'
import type { Carried, LyingThing, SavedWalk } from './savedWalk'
import { Surroundings } from './surroundings'

export type Surface = 'wood' | 'ground' | 'stone'
export type StepSurface = 'leaves' | 'water' | 'snow' | 'wood' | 'stone'
export type GameEvent =
  | Exclude<GearEvent, { readonly type: 'shakeTree' }>
  | IceEvent
  | LeavesEvent
  /** Birds were startled. */
  | { readonly type: 'flush'; readonly position: Vec3 }
  | { readonly type: 'impact'; readonly surface: Surface; readonly position: Vec3; readonly strength: number }
  /**
   * Something went into the water. `drops` is what it threw into the air, with the places where they come down.
   * `velocity` is how it went in, m/s: whoever is told of the splash throws up drops of their own from that.
   */
  | { readonly type: 'splash'; readonly itemId: number | null; readonly position: Vec3; readonly strength: number; readonly size: number; readonly velocity: Vec3; readonly drops: readonly Drop[] }
  | { readonly type: 'shake'; readonly treeId: number; readonly drops: number; readonly snow: number; readonly strength: number }
  /** An animal lets itself be heard. */
  | { readonly type: 'call'; readonly voice: Voice; readonly position: Vec3 }
  /** `leaves` is how deep fallen leaves lie there, metres. */
  | { readonly type: 'step'; readonly surface: StepSurface; readonly pace: Pace; readonly position: Vec3; readonly leaves: number }
  | { readonly type: 'discovery'; readonly landmark: Landmark }

/** What this player did to the forest that the others in the room cannot see for themselves. */
export type Deed = FootDeed | { readonly type: 'shake'; readonly treeId: number; readonly strength: number; readonly x: number; readonly z: number }
/** What a player tells the others of what happened where they are. */
export type Telling = Extract<GameEvent, { readonly type: 'impact' | 'splash' | 'soil' | 'step' | 'leaves' }>
/**
 * The same as it is told. A splash comes without its drops: they are thrown up again by everybody who hears of it. A step
 * and a kick into leaves come without how deep these are: everybody has the same leaves and looks for themselves.
 */
export type Told =
  | Exclude<Telling, { readonly type: 'splash' | 'step' | 'leaves' }>
  | Omit<Extract<Telling, { readonly type: 'splash' }>, 'drops'>
  | Omit<Extract<Telling, { readonly type: 'step' }>, 'leaves'>
  | Omit<LeavesEvent, 'depth'>

/** Somebody who looks at the forest without being in it: a camera on its flight. Yaw 0 looks toward -z. */
export interface Onlooker { readonly x: number; readonly z: number; readonly yaw: number }

export interface WarmUp { readonly settleSeconds: number; readonly waterSeconds: number }
const WARM_UP: WarmUp = { settleSeconds: 2.5, waterSeconds: 9 }

const WASH_SECONDS = 0.5
const ROOT_REACH = 0.3
/** No tree has roots wider than this. */
const ROOTS_AT_MOST = 3
/** How much a full backpack slows the player down. */
const PACK_LOAD = 0.22
const HAND_SHAKE = 0.85
const IMPACT_SHAKE = 14
/** A blow in the terms of an impact: change of speed for a light and a heavy tool, m/s. */
const BLOW = { light: 3, perKilogram: 1.4, most: 8, shake: 0.35, shakePerKilogram: 0.16 } as const
const QUIET_IMPACT = 0.5
/** Ice under a blow with something in the hand, per m/s, and under things that fall on it. */
const ICE_BLOW = { radius: 0.25, force: 0.22 } as const
const ICE_FALL = { radius: 0.18, force: 4 } as const
/** Enough for any ice. */
const THROUGH = 3
/** The feet sink in a little before they count as dry. */
const WET_FEET = 0.12
/** Light at which snow still lies on the way inside. */
const SNOWY = 0.7
const LOOK_SECONDS = 0.25
/** Foundations reach this far beyond the walls, metres. */
const FOUNDATION = 0.9
const RECYCLE_SECONDS = 1
const GATHER_SECONDS = 0.25
/** Seconds the water gets after a jump to a place nobody has been to. */
const ARRIVAL: WarmUp = { settleSeconds: 1, waterSeconds: 3 }
/** A camera that turns up further away than this has jumped: its place is made at once, metres. */
const CAMERA_JUMP = 40
/** A camera flies more than twice as fast as anybody runs, so the forest ahead of it is made in more portions per step. */
const PORTIONS_FOR_CAMERA = 3
const RECYCLE_MARGIN = 2.5
/** Animals have a sequence of their own: the forest does not change with them. */
const WILDLIFE_SEED = 4711
/** From here on the stream is no place for ducks and kingfishers. */
const FROZEN = 0.2
const OUT_OF_SIGHT = 14
/** Splashes have a sequence of their own as well. */
const SPRAY_SEED = 2718
/**
 * What a splash stirs up from the bed: as muddy as `most` under a strong one, in a cloud `around` metres wide and
 * `wider` per metre of the thing. Water deeper than `depth` sizes of the thing keeps it off the bed, from the first
 * number a little, from the second altogether.
 */
const STIR = { most: 0.85, around: 0.15, wider: 2.2, depth: [1.5, 5] } as const
/** Under more ice than this no water comes out. */
const CLOSED = 0.5
/** Height of the water surface, or null where there is none, and the metres of water below it. */
interface Pool { readonly surface: number | null; readonly depth: number }
/** A thing that goes in pushes the water aside: within so many metres around it, and so hard at a full splash. */
const SHOVE = { around: 0.12, most: 0.07 } as const
/** A boot that goes through the ice, m/s forward and down. */
const BOOT_PLUNGE = { ahead: 3, down: 1 } as const
/** Share of the speed of a blow that is left when it reaches the bed of the stream. */
const BLOW_PLUNGE = 0.5

const solidOfBoulder = ({ variant, x, y, z, yaw, scale }: BoulderPlacement): Solid => {
  const shape = ITEM_SHAPES.rock[variant]!
  if (shape.kind !== 'rock') throw new Error('Boulders use rock shapes')
  const { radii } = shape
  return { kind: 'ellipsoid', center: vec3(x, y, z), rotation: quatFromYaw(yaw), radii: vec3(radii.x * scale, radii.y * scale, radii.z * scale), solidity: 0.97 }
}

/** Everything in the backpack and in the hand. */
const carriedIds = ({ pack, hand }: Carried): readonly number[] => [...pack.slots.flatMap((slot) => slot ?? []), ...(hand ? [hand.id] : [])]

export const viewDirection = (yaw: number, pitch: number): Vec3 =>
  vec3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))

/** Level direction in which somebody wants to walk. */
const wayOf = ({ forward, right, yaw }: MoveIntent): Vec3 =>
  normalize(vec3(-Math.sin(yaw) * forward + Math.cos(yaw) * right, 0, -Math.cos(yaw) * forward - Math.sin(yaw) * right))

/** 1 for somebody who walks where they look, 0 to the side, -1 backwards. */
const forwardIn = ({ direction }: View, motion: Vec3): number =>
  dot(normalize(vec3(direction.x, 0, direction.z)), normalize(vec3(motion.x, 0, motion.z)))

/** The whole game without pictures or sound: fixed steps in, events out. */
export class Simulation {
  readonly physics = new PhysicsWorld()
  readonly ground = new Ground()
  readonly water: StreamWater
  readonly forest: Forest
  readonly trees: TreeIndex
  readonly snow = new SnowCaps()
  readonly ice: IceSheet
  /** What makes the water muddy where something went in. */
  readonly silt: Silt
  readonly marks = new BootMarks()
  /** Water that splashed onto dry ground. */
  readonly wetMarks = new WetMarks()
  readonly player: Player
  readonly gear: Gear
  readonly footwork: Footwork
  readonly shovelId: number
  /** Things that an earlier walk left where they lie now. Whoever comes into this forest later has to be told about them. */
  readonly movedBefore: readonly number[]
  readonly wildlife: Wildlife
  /** The other players in the room. Nobody, while walking alone. */
  readonly companions: Companions
  /** How many insects of every kind fly at the moment. They are only drawn. */
  insects: Readonly<Record<InsectKind, number>>
  private env: EnvironmentState
  private target: EnvironmentState
  private events: readonly GameEvent[] = []
  private deeds: readonly Deed[] = []
  private submerged: ReadonlyMap<number, number> = new Map()
  private readonly legs: Legs
  private readonly surroundings: Surroundings
  private legLoad = 1
  private readonly steps = new Steps()
  private clock = 0
  private untilRecycle = RECYCLE_SECONDS
  private untilGather = 0
  private untilWash = WASH_SECONDS
  private untilLook = LOOK_SECONDS
  private known: ReadonlySet<string> = new Set()
  private sights: ReadonlySet<Sight> = NO_SIGHTS
  private shovelSpot = 0
  private flushedAt: number | null = null
  private view: View = { eye: vec3(0, 0, 0), direction: vec3(0, 0, -1) }
  private readonly spray = createRandom(SPRAY_SEED)
  private onlooker: Onlooker | null = null

  /** `shovelSpot` picks the hiding place of the shovel. A saved walk goes on where it stopped, also with the shovel. */
  constructor(readonly layout: Layout, settings: Settings, warmUp: WarmUp = WARM_UP, shovelSpot = 0, walk: SavedWalk | null = null) {
    this.movedBefore = walk?.things.map(({ id }) => id) ?? []
    this.env = this.target = targetEnvironment(settings)
    // First of all: everything else is built on this ground.
    if (walk) this.ground.restore(walk.soil)
    this.water = new StreamWater(this.ground, layout.wood, layout.boulders.map(solidOfBoulder))
    if (walk) this.water.recall(walk.water, walk.things.filter(({ awake }) => !awake))
    this.shovelId = layout.items.length
    // The shovel is no part of any section, it exists from the beginning.
    const shovel = walk?.things.find(({ id }) => id === this.shovelId)
    this.surroundings = new Surroundings(layout, this.physics, this.ground, this.water, () => this.env.inflow,
      walk?.things.filter((thing) => thing !== shovel), walk ? new Set(carriedIds(walk)) : undefined)
    this.trees = new TreeIndex(layout.trees)
    this.companions = new Companions(this.physics)
    this.companions.ownName = settings.name
    if (shovel) this.physics.addItem(this.shovel, shovel.position, shovel.rotation, true)
    this.arrive(walk?.player.x ?? START.x, warmUp, walk)
    this.shovelSpot = Math.abs(Math.floor(walk?.shovelSpot ?? shovelSpot)) % layout.shovelSpots.length
    if (!shovel) this.hideShovel(this.shovelSpot)
    this.forest = new Forest(layout.trees)
    for (let i = 0; i < 60; i++) this.forest.update(0.5, { ...this.env, settling: true })
    this.player = new Player(this.physics, START.x, zAt(START.x, START.distance), (x, z) => this.ground.heightAt(x, z))
    this.gear = new Gear(this.physics, this.ground, (x, z) => this.obstacleAt(x, z), (event) => this.hearGear(event),
      ({ eye, direction }, reach) => branchOnRay(this.trees.between(eye.x - CROWN, eye.x + CROWN), eye, direction, reach))
    this.legs = new Legs(this.physics)
    this.wildlife = new Wildlife(new Habitat(layout, this.trees, {
      heightAt: (x, z) => this.ground.heightAt(x, z), surfaceAt: (x, z) => this.water.sim.surfaceAt(x, z),
    }), createRandom(WILDLIFE_SEED))
    this.wildlife.configure(settings)
    this.insects = insectsIn(settings)
    this.ice = new IceSheet(this.water.sim)
    this.silt = new Silt(this.water.sim)
    this.footwork = new Footwork({ physics: this.physics, ground: this.ground, water: this.water.sim, ice: this.ice, marks: this.marks }, this.player,
      (event) => this.hearFeet(event), (strike) => this.hearGear(strike), (deed) => this.tell(deed))
    if (walk) this.resume(walk)
  }

  /** Free what the browser does not free by itself. The simulation is of no use afterwards. */
  dispose(): void { this.physics.dispose() }

  /** The player and everything that belongs to no place in the forest. */
  private resume(walk: SavedWalk): void {
    const { player, things } = walk
    this.player.resume(player, player.crouching)
    const { feet } = this.player
    for (const id of carriedIds(walk)) if (id !== this.shovelId) this.physics.addItem(this.layout.items[id]!, feet, quatFromYaw(0))
    this.gear.resume(walk)
    // Whatever was moving falls or drifts on from where it was.
    for (const { id, awake } of things) if (awake) this.physics.items.get(id)?.body.wakeUp()
    this.recall(walk)
  }

  /**
   * What the player knows of the forest and how long they have walked. By itself for a player who comes back into a
   * room: the forest is told by the others then. Only before the first step, nothing may have looked at the clock yet.
   */
  recall({ places, sights, seconds }: Pick<SavedWalk, 'places' | 'sights' | 'seconds'>): void {
    this.known = new Set(places)
    this.sights = new Set(sights)
    this.clock = seconds
  }

  /** Things of an earlier walk that lie in places which are not there yet. */
  get waiting(): readonly LyingThing[] { return this.surroundings.waiting }

  /**
   * All that the player changed, to go on later. `yaw` and `pitch` are the direction of the view.
   * `far`: things that others in the room moved where this player has not been, so that they exist here only by word.
   */
  remember({ yaw, pitch }: { readonly yaw: number; readonly pitch: number }, far: readonly LyingThing[] = []): SavedWalk {
    const { carried } = this.gear
    // A hand may still be on its way to what counts as carried. What is just being thrown does not any more: it falls from there.
    const inHands = new Set(carriedIds(carried))
    // The shovel in its hiding place is fixed, and what gets lost turns up again where it was in the beginning.
    const lying = [...this.physics.items.values()].filter(({ id, body }) => body.isEnabled() && !body.isFixed() && !inHands.has(id) && !this.isLost(body.translation()))
    const told = far.filter(({ id, position }) => !this.physics.items.has(id) && !this.isLost(position))
    // The word of the others is newer than what an earlier walk knew.
    const newer = new Set(told.map(({ id }) => id))
    return {
      ...carried,
      seconds: this.clock, player: { ...this.player.foothold, yaw, pitch, crouching: this.player.isCrouching },
      soil: this.ground.changes(), water: this.water.raised(),
      things: [...told, ...this.waiting.filter(({ id }) => !newer.has(id)), ...lying.map(({ id, body }) => ({ id, position: body.translation(), rotation: body.rotation(), awake: !body.isSleeping() }))],
      shovelSpot: this.shovelSpot, places: [...this.known], sights: [...this.sights],
    }
  }

  private get shovel(): ItemSpec { return { id: this.shovelId, kind: 'shovel', variant: 0, scale: 1 } }

  /** Stuck upright in the soil, as if somebody had just stopped working. */
  private hideShovel(n: number): void {
    this.shovelSpot = n
    const spot = this.layout.shovelSpots[n]!
    const upright = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 }
    const lean = { x: Math.sin(0.09), y: 0, z: 0, w: Math.cos(0.09) }
    const item = this.physics.items.get(this.shovelId)
      ?? this.physics.addItem(this.shovel, vec3(0, 0, 0), upright)
    item.body.setBodyType(RAPIER.RigidBodyType.Fixed, false)
    item.body.setTranslation(vec3(spot.x, this.ground.heightAt(spot.x, spot.z) + 0.49, spot.z), false)
    item.body.setRotation(quatMultiply(quatFromYaw(spot.yaw), quatMultiply(lean, upright)), false)
  }

  /** Why nobody can dig here. */
  private obstacleAt(x: number, z: number): 'roots' | 'masonry' | 'thicket' | null {
    if (distanceToWalls(x, z) < FOUNDATION) return 'masonry'
    if (!this.ground.canChange(x, z)) return 'thicket'
    const blocked = this.trees.between(x - ROOTS_AT_MOST, x + ROOTS_AT_MOST).some((t) => {
      const reach = SPECIES[t.species]!.radius * t.scale * 1.5 + SPECIES[t.species]!.footprint * t.scale + ROOT_REACH
      return Math.abs(t.x - x) < reach && Math.hypot(t.x - x, t.z - z) < reach
    })
    return blocked ? 'roots' : null
  }

  private hearGear(event: GearEvent): void {
    if (event.type === 'shakeTree') this.shakeTree(event.treeId, HAND_SHAKE, this.view.direction.x, this.view.direction.z)
    else {
      this.emit(event)
      if (event.type === 'strike') this.strike(event)
      if (event.type === 'soil') this.turnOver(event.position)
    }
  }

  private hearFeet(event: FootworkEvent): void {
    if (event.type !== 'splash') return this.emit(event)
    const { x, z } = this.view.direction
    const flat = Math.max(1e-6, Math.hypot(x, z))
    this.splash(null, event.position, vec3((x / flat) * BOOT_PLUNGE.ahead, -BOOT_PLUNGE.down, (z / flat) * BOOT_PLUNGE.ahead), event.size, event.strength)
  }

  /** The highest of ground and water: where a drop comes down. */
  private readonly floorAt: FloorAt = (x, z) => {
    const ground = this.ground.heightAt(x, z)
    const surface = this.water.sim.surfaceAt(x, z)
    return surface !== null && surface > ground ? { height: surface, water: true } : { height: ground, water: false }
  }

  /** The water at one place, as a splash finds it. */
  private poolAt(x: number, z: number): Pool {
    const { sim } = this.water
    return { surface: sim.surfaceAt(x, z), depth: sim.depthAt(x, z) }
  }

  /**
   * Something went into the stream: water flies up, and where it comes down on dry ground it leaves a mark that dries.
   * `pool` is the water as it was before the thing pushed it aside, for those who have done that already.
   * Without `spray` nothing flies: the splash is only seen and heard.
   */
  private splash(itemId: number | null, position: Vec3, velocity: Vec3, size: number, strength: number, pool = this.poolAt(position.x, position.z), spray = true): GameEvent {
    const { x, z } = position
    const { surface, depth } = pool
    const open = spray && surface !== null && this.ice.coverAt(x, z) <= CLOSED
    const drops = open ? spatter({ position: vec3(x, surface, z), velocity, size, depth }, this.spray).map((launch) => fall(launch, this.floorAt)) : []
    if (open) this.silt.stir(x, z, STIR.around + size * STIR.wider, strength * STIR.most * (1 - smoothstep(...STIR.depth, depth / size)))
    for (const { landing, radius, vx, vz, delay, flight, inWater } of drops) {
      if (inWater) continue
      for (const stain of splatter(landing.x, landing.z, radius, Math.atan2(vz, vx), this.spray)) this.wetMarks.add(stain, delay + flight)
    }
    const event = { type: 'splash', itemId, position, strength, size, velocity, drops } as const
    this.emit(event)
    return event
  }

  /** Digging and heaping leave no old marks and no ice behind. */
  private turnOver({ x, z }: Vec3): void {
    this.marks.erase(x, z, DIG.radius)
    this.wetMarks.erase(x, z, DIG.radius)
    this.footwork.breakIce(x, z, DIG.radius, THROUGH)
  }

  /** What a blow with a stick, a rock or a boot does to the forest. */
  private strike({ target, position, tool, mass }: Strike): void {
    const strength = Math.min(BLOW.most, BLOW.light + mass * BLOW.perKilogram)
    const surface = this.water.sim.surfaceAt(position.x, position.z)
    const underWater = surface !== null && surface > position.y + 0.01
    const size = tool === 'rock' ? 0.12 : 0.06
    // Whatever was hit below the water, the ice above it was in the way.
    if (underWater) this.footwork.breakIce(position.x, position.z, ICE_BLOW.radius + size, strength * ICE_BLOW.force)
    if (target.type === 'ground' && underWater) {
      this.splash(null, vec3(position.x, surface, position.z), scale(this.view.direction, strength * BLOW_PLUNGE), size, Math.min(1, strength / 9))
      this.water.sim.disturb(position.x, position.z, 0.12 + size, strength * 0.004)
      return
    }
    this.emit({ type: 'impact', surface: target.type === 'ground' || (target.type === 'stone' && tool === 'boot') ? 'ground' : target.type === 'stone' && tool === 'rock' ? 'stone' : 'wood', position, strength })
    if (target.type === 'tree') this.shakeTree(target.id, Math.min(0.9, BLOW.shake + mass * BLOW.shakePerKilogram), this.view.direction.x, this.view.direction.z)
  }

  get hands(): Hands { return this.gear.hands }
  /** The step that the player is making. A foot comes down exactly when it is heard. */
  get stride(): Stride { return this.steps.stride }
  /** The same between the last two movements: pictures come more often than those. */
  strideAt(alpha: number): Stride { return this.steps.strideAt(alpha) }
  /** What the steps do to the head, between the last two movements. */
  swayAt(alpha: number): Sway { return this.steps.swayAt(alpha) }
  /** Eyes of the player between the last two movements, with the head held level: they follow the body when it bends down or kicks. */
  eyeAt(alpha: number): Vec3 { return add(this.player.eye(alpha), add(this.hands.bendAt(alpha), this.footwork.leanAt(alpha))) }
  get environment(): EnvironmentState { return this.env }
  get targetEnvironment(): EnvironmentState { return this.target }
  get time(): number { return this.clock }
  /** Places the player has been to. */
  get discovered(): readonly Landmark[] { return this.landmarks.filter(({ id }) => this.known.has(id)) }
  /** When the jackdaws flew up, by the clock of this walk, or null while they sit on the tower. */
  get birdsUp(): number | null { return this.flushedAt }
  configure(settings: Settings): void {
    this.companions.ownName = settings.name
    this.target = targetEnvironment(settings)
    this.wildlife.configure(settings)
    this.insects = insectsIn(settings)
  }

  /** Jump straight to the target weather, used when a session starts. */
  settleEnvironment(): void { this.env = this.target }

  takeEvents(): readonly GameEvent[] {
    const taken = this.events
    this.events = []
    return taken
  }

  private emit(...events: readonly GameEvent[]): void { this.events = [...this.events, ...events] }

  /** What this player did since the last call, for the others in the room. */
  takeDeeds(): readonly Deed[] {
    const taken = this.deeds
    this.deeds = []
    return taken
  }

  private tell(deed: Deed): void { this.deeds = [...this.deeds, deed] }

  shakeTree(id: number, strength: number, x: number, z: number): void {
    this.tell({ type: 'shake', treeId: id, strength, x, z })
    this.shake(id, strength, x, z)
  }

  private shake(id: number, strength: number, x: number, z: number): void {
    const { drops, snow } = this.forest.shake(id, strength, x, z)
    this.emit({ type: 'shake', treeId: id, drops, snow, strength })
  }

  /** Do what another player did where they are: the same ice breaks, the same tree drops its snow. */
  repeat(deed: Deed): void {
    if (deed.type === 'ice') this.footwork.breakIce(deed.x, deed.z, deed.radius, deed.force, false)
    else if (deed.type === 'mark') this.marks.add(deed.footfall, deed.print)
    else this.shake(deed.treeId, deed.strength, deed.x, deed.z)
  }

  /**
   * Something happened where another player is: it is seen and heard here too, and the water feels it.
   * Returns what this simulation reports of it, which must not be told to the others again.
   * `spray` is false for a splash of somebody who tells of more than a walker makes: it throws up nothing.
   */
  hear(event: Told, spray = true): GameEvent {
    const { x, z } = event.position
    if (event.type === 'splash') {
      // As where a thing falls in here: the splash is made of the water that lies there before it is pushed aside.
      const pool = this.poolAt(x, z)
      this.water.sim.disturb(x, z, SHOVE.around + event.size, event.strength * SHOVE.most)
      return this.splash(event.itemId, event.position, event.velocity, event.size, event.strength, pool, spray)
    }
    if (event.type === 'step') {
      if (event.surface === 'water') this.water.sim.disturb(x, z, 0.18, 0.012)
      const step = { ...event, leaves: this.leavesUnder(event.surface, event.position) }
      this.emit(step)
      return step
    }
    if (event.type === 'leaves') {
      const swept = { ...event, depth: this.leavesUnder('leaves', event.position) }
      this.emit(swept)
      return swept
    }
    if (event.type === 'soil') {
      this.marks.erase(x, z, DIG.radius)
      this.wetMarks.erase(x, z, DIG.radius)
    }
    this.emit(event)
    return event
  }

  /** The jackdaws flew up this many seconds ago, or sit on the tower: told by somebody who was here before. */
  birdsWereUp(seconds: number | null): void { this.flushedAt = seconds === null ? null : this.clock - seconds }

  step(intent: MoveIntent, pitch: number): void {
    this.clock += STEP
    this.env = approachEnvironment(this.env, this.target, STEP)
    this.companions.step(this.clock)
    const { feet } = this.player
    // On a trunk above the stream the feet stay dry.
    const waterDepth = Math.max(0, Math.min(this.water.sim.depthAt(feet.x, feet.z), (this.water.sim.surfaceAt(feet.x, feet.z) ?? feet.y) - feet.y + WET_FEET))
    this.player.step(intent, STEP, {
      waterDepth, most: this.footwork.speedLimit(wayOf(intent)),
      load: this.legLoad * this.hands.slowdown(wayOf(intent), SPEED[this.player.pace]) * (1 - PACK_LOAD * weightOf(this.gear.backpack) / BACKPACK.maxWeight),
    })
    this.legLoad = this.legs.step(this.player, this.hands.item?.id ?? null, STEP)
    this.footwork.swing()
    this.view = { eye: eyesAt(add(this.player.eye(1), this.footwork.leanAt()), intent.yaw, pitch), direction: viewDirection(intent.yaw, pitch) }
    this.gear.step(this.view, STEP)
    // Before the feet move: the picture shows them after the step was counted, and the marks have to lie below the same feet.
    this.reportSteps(waterDepth)
    this.footwork.step(this.view, this.env, this.stride, this.hands.lunge)
    this.moveWater()
    this.physics.step()
    this.reportImpacts(this.physics.takeImpacts())
    this.forest.update(STEP, { ...this.env, settling: false })
    this.snow.update(this.physics.nearby, this.submerged, this.env, STEP, isSheltered)
    this.wetMarks.update(this.env, STEP)
    this.washSoil()
    this.lookAround()
    this.moveAnimals(intent.yaw)
    this.recycle()
    this.look()
  }

  /**
   * A camera looks at the forest from somewhere else, or with null no longer. The part of the forest around it is alive
   * then instead of the one around the player: things lie there, the water runs, and animals show themselves to it.
   * The player stays where they are and finds nothing meanwhile. Only for somebody who walks alone: the others in a
   * room count on this forest being alive where its player stands.
   *
   * Where the camera jumps, the forest is made at once, but no time passes for it there as it does after `teleport`:
   * that would be seconds without the things that hold the water back, and a dam of an earlier walk would let its pond
   * go. Whoever shows the picture waits a moment instead, while the steps go on as always.
   */
  watch(onlooker: Onlooker | null): void {
    const before = this.alive
    this.onlooker = onlooker
    const x = this.alive
    if (Math.abs(x - before) <= CAMERA_JUMP) return
    this.surroundings.complete(x)
    this.physics.gather(x)
    this.water.focusOn(x)
  }

  /** Where along the stream the forest is alive. */
  private get alive(): number { return this.onlooker?.x ?? this.player.feet.x }

  private moveAnimals(ownYaw: number): void {
    const { x, z } = this.onlooker ?? this.player.feet
    const yaw = this.onlooker?.yaw ?? ownYaw
    const calls = this.wildlife.step(STEP, { x, z, yaw, range: sightThrough(this.env.fogDensity) }, this.env.ice > FROZEN)
    if (calls.length > 0) this.emit(...calls.map((call) => ({ type: 'call', ...call }) as const))
  }

  /**
   * Somebody is there already when the walk begins, wherever that is. `yaw` is the direction of the view.
   * Only before the first picture: later on nobody may appear out of nothing.
   */
  welcome(season: Season, yaw: number): void {
    const { x, z } = this.player.feet
    this.wildlife.open(season, this.wildlife.sceneAt({ x, z, yaw, range: sightThrough(this.env.fogDensity) }, this.env.ice > FROZEN))
  }

  /** Prepare what the player walks toward. */
  private look(): void {
    const x = this.alive
    this.surroundings.follow(x, this.onlooker ? PORTIONS_FOR_CAMERA : 1)
    this.untilGather -= STEP
    if (this.untilGather > 0) return
    this.untilGather = GATHER_SECONDS
    this.physics.gather(x)
  }

  /** Bring a place to life at once, with everything lying still and the water running. */
  private arrive(x: number, { settleSeconds, waterSeconds }: WarmUp, walk: SavedWalk | null = null): void {
    const isNew = this.surroundings.complete(x)
    this.physics.gather(x)
    this.water.focusOn(x)
    if (!isNew) return
    for (let t = 0; t < settleSeconds; t += STEP) this.physics.step()
    this.physics.takeImpacts()
    if (!walk) {
      this.water.settle(this.env.inflow, waterSeconds)
      return
    }
    this.layBack(walk.things)
    // Things in the water hold it back from the first moment, or the pond behind them would run out.
    for (let t = 0; t < waterSeconds; t += STEP) this.water.update(this.physics.nearby, STEP, this.env.inflow)
  }

  /** New things wake up when they first touch the ground or each other, and piles would slip a little with every load. */
  private layBack(things: readonly LyingThing[]): void {
    for (const { id, position, rotation } of things) {
      const item = this.physics.items.get(id)
      if (item) this.physics.layStill(item, position, rotation)
    }
  }

  /** Jump to another place, for tests and pictures. */
  teleport(x: number, z: number): void {
    this.arrive(x, ARRIVAL)
    this.player.teleport(x, z)
  }

  private lookAround(): void {
    this.untilLook -= STEP
    if (this.untilLook > 0) return
    this.untilLook = LOOK_SECONDS
    const { seen, news } = seeSights(this.sights, this.player.feet)
    this.sights = seen
    this.emit(...news.map((notice) => ({ type: 'notice', notice }) as const))
    const before = this.flushedAt
    // The birds stay up as long as anybody is near, and fly up for whoever comes first.
    const scares = [this.player.feet, ...this.companions.all.map(({ now }) => now.feet)].map((feet) => startle(before, feet, this.clock))
    this.flushedAt = scares.find((time) => time !== null) ?? null
    if (before === null && this.flushedAt !== null) this.emit({ type: 'flush', position: SEATS[0]! })
    this.discover()
  }

  private discover(): void {
    const { feet } = this.player
    const { known, found } = discover(this.known, this.landmarks, feet.x, feet.z)
    this.known = known
    this.emit(...found.map((landmark) => ({ type: 'discovery', landmark }) as const))
  }

  private washSoil(): void {
    this.untilWash -= STEP
    if (this.untilWash > 0) return
    this.untilWash = WASH_SECONDS
    this.ground.wash(WASH_SECONDS, this.ownCurrent())
  }

  /** Where several players stand at the same dam, one of them washes its soil away for all. */
  private ownCurrent(): Current {
    const { current } = this.water
    if (this.companions.all.length === 0) return current
    const { nz, minX, cell } = this.ground
    return { speed: current.speed, depth: (c) => (this.companions.keeps(minX + (Math.floor(c / nz) + 0.5) * cell, FAR.last) ? current.depth(c) : 0) }
  }

  /** The shovel is a place of its own as long as nobody carries it. */
  private get landmarks(): readonly Landmark[] {
    const shovel = this.physics.items.get(this.shovelId)
    if (!shovel?.body.isEnabled() || this.hands.item?.id === this.shovelId || this.physics.isTaken(this.shovelId)) return LANDMARKS
    const { x, z } = shovel.body.translation()
    return [...LANDMARKS, shovelLandmark(x, z)]
  }

  /** Ice holds on to whatever floats: the current only moves things where the stream is open or the ice is broken. */
  private frozenField(): WaterField {
    const { sim } = this.water
    return {
      surfaceAt: (x, z) => sim.surfaceAt(x, z),
      velocityAt: (x, z) => {
        const v = sim.velocityAt(x, z)
        const open = 1 - this.ice.coverAt(x, z)
        return { x: v.x * open, z: v.z * open }
      },
    }
  }

  private moveWater(): void {
    const { sim } = this.water
    const wet = new Map<number, number>()
    for (const contact of applyWater(this.physics.nearby, this.env.ice > 0.01 ? this.frozenField() : sim, STEP)) {
      wet.set(contact.itemId, contact.submerged)
      const item = this.physics.items.get(contact.itemId)
      const before = this.submerged.get(contact.itemId) ?? 0
      // What another player threw splashes where they play, and they tell.
      if (!item || before > 0.02 || contact.speed < 0.9 || this.physics.led.has(item.id)) continue
      const size = Math.min(0.35, Math.cbrt(item.mass / 2450))
      const strength = splashStrength(contact.speed, size)
      // The splash is made of the water that lies here now, before it is pushed aside.
      const pool = this.poolAt(contact.position.x, contact.position.z)
      sim.disturb(contact.position.x, contact.position.z, SHOVE.around + size, strength * SHOVE.most)
      this.footwork.breakIce(contact.position.x, contact.position.z, ICE_FALL.radius + size, strength * ICE_FALL.force)
      // The water has begun to brake it: the direction is the one it has now, the speed the one it came with.
      const velocity = item.body.linvel()
      this.splash(item.id, contact.position, scale(velocity, contact.speed / Math.max(1e-6, length(velocity))), size, strength, pool)
    }
    this.submerged = wet
    this.water.focusOn(this.alive)
    this.water.update(this.physics.nearby, STEP, this.env.inflow)
    this.silt.update(STEP)
  }

  private reportImpacts(impacts: readonly Impact[]): void {
    for (const { itemId, other, position, strength } of impacts) {
      // What another player moves hits things where they play, and they tell.
      if (strength < QUIET_IMPACT || this.physics.led.has(itemId) || (other.type === 'item' && this.physics.led.has(other.id))) continue
      const item = this.physics.items.get(itemId)
      const stone = item?.kind === 'rock' && other.type === 'item' && this.physics.items.get(other.id)?.kind === 'rock'
      this.emit({ type: 'impact', surface: other.type === 'ground' || item?.kind === 'moss' ? 'ground' : stone || (item?.kind === 'rock' && other.type === 'stone') ? 'stone' : 'wood', position, strength })
      if (other.type === 'tree' && item && strength > 2) {
        const v = item.body.linvel()
        const speed = Math.max(0.1, Math.hypot(v.x, v.z))
        this.shakeTree(other.id, Math.min(0.7, (strength * Math.min(2, item.mass + 0.3)) / IMPACT_SHAKE), -v.x / speed, -v.z / speed)
      }
    }
  }

  private surfaceUnder(waterDepth: number): StepSurface {
    const { standsOn, feet } = this.player
    if (standsOn === 'wood' || standsOn === 'planks') return 'wood'
    if (waterDepth > 0.02) return 'water'
    if (this.env.snowCover > 0.4 && daylightAt(feet) > SNOWY) return 'snow'
    return standsOn === 'stone' ? 'stone' : 'leaves'
  }

  private reportSteps(waterDepth: number): void {
    const { player, footwork } = this
    const { distanceWalked: distance, speed, isGrounded: grounded } = player
    if (!this.steps.update({ distance, speed, forward: forwardIn(this.view, player.motion), grounded }, footwork.drivenStep, STEP)) return
    const { feet } = player
    const surface = this.surfaceUnder(waterDepth)
    if (surface === 'water') this.water.sim.disturb(feet.x, feet.z, 0.18, 0.012)
    this.emit({ type: 'step', surface, pace: player.pace, position: feet, leaves: this.leavesUnder(surface, feet) })
  }

  /** How deep fallen leaves lie under a boot, metres. */
  private leavesUnder(surface: StepSurface, { x, z }: Vec3): number {
    return surface === 'leaves' ? looseDepth(x, z, { ground: this.ground, water: this.water.sim }, this.env) : 0
  }

  /** At the ends of the stream, or below the ground. */
  private isLost({ x, y, z }: Vec3): boolean {
    return x > WORLD.maxX - RECYCLE_MARGIN || x < WORLD.minX + RECYCLE_MARGIN || y < this.ground.heightAt(x, z) - 1.5
  }

  /** The only shovel must never be lost for good. */
  private returnShovel(): void {
    const item = this.physics.items.get(this.shovelId)
    if (!item || !item.body.isEnabled() || !item.body.isDynamic() || this.physics.led.has(item.id)) return
    if (this.isLost(item.body.translation())) {
      this.hideShovel(0)
      // It has to be found again: the map must not show the hiding place.
      this.known = new Set([...this.known].filter((id) => id !== SHOVEL_ID))
    }
  }

  /** What floats away or leaves the world comes back where it started, out of sight. */
  private recycle(): void {
    this.untilRecycle -= STEP
    if (this.untilRecycle > 0) return
    this.untilRecycle = RECYCLE_SECONDS
    // A camera sees as well as a walker: nothing turns up again in front of it.
    const walkers = [this.player.feet, ...(this.onlooker ? [this.onlooker] : []), ...this.companions.all.map(({ now }) => now.feet)]
    this.returnShovel()
    for (const item of this.physics.nearby) {
      const spawn = this.layout.items[item.id]
      if (!spawn || !item.body.isEnabled() || this.hands.item?.id === item.id || this.physics.isTaken(item.id) || this.physics.led.has(item.id)) continue
      const p = item.body.translation()
      if (!this.isLost(p) || (p.y > -20 && walkers.some((feet) => Math.hypot(spawn.x - feet.x, spawn.z - feet.z) < OUT_OF_SIGHT))) continue
      item.body.setTranslation(vec3(spawn.x, this.ground.heightAt(spawn.x, spawn.z) + 0.3, spawn.z), true)
      item.body.setLinvel(vec3(0, 0, 0), true)
      item.body.setAngvel(vec3(0, 0, 0), true)
    }
  }
}
