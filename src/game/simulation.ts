import RAPIER from '@dimforge/rapier3d-compat'
import { approachEnvironment, targetEnvironment, type EnvironmentState } from '../config/environment'
import type { Settings } from '../config/settings'
import { clamp01, quatFromYaw, quatMultiply, vec3, type Vec3 } from '../core/math'
import { applyWater, type WaterField } from '../physics/buoyancy'
import { PhysicsWorld, STEP, type Impact, type Item } from '../physics/physicsWorld'
import { weightOf, BACKPACK } from '../player/backpack'
import type { Hands, View } from '../player/hands'
import type { Stride } from '../player/gait'
import { eyesAt } from '../player/head'
import { Player, type MoveIntent, type Pace } from '../player/player'
import { BootMarks } from '../sim/bootMarks'
import { Forest } from '../sim/forest'
import { SnowCaps } from '../sim/snowCaps'
import type { Solid } from '../sim/rasterize'
import { StreamWater } from '../sim/streamWater'
import { DIG, Ground } from '../world/ground'
import { ITEM_SHAPES } from '../world/itemShapes'
import type { BoulderPlacement, ItemSpawn, Layout } from '../world/layout'
import { WORLD, zAt } from '../world/stream'
import { terrainHeight } from '../world/terrain'
import { SPECIES } from '../world/treeSkeleton'
import { trunkPieces } from '../world/treeShapes'
import { IceSheet } from '../sim/iceSheet'
import { branchOnRay } from '../world/branches'
import { Legs } from '../player/legs'
import { Footwork, type IceEvent } from './footwork'
import { Gear, type GearEvent, type Strike } from './gear'

export type Surface = 'wood' | 'ground' | 'stone'
export type GameEvent =
  | Exclude<GearEvent, { readonly type: 'shakeTree' }>
  | IceEvent
  | { readonly type: 'impact'; readonly surface: Surface; readonly position: Vec3; readonly strength: number }
  | { readonly type: 'splash'; readonly itemId: number | null; readonly position: Vec3; readonly strength: number; readonly size: number }
  | { readonly type: 'shake'; readonly treeId: number; readonly drops: number; readonly snow: number; readonly strength: number }
  | { readonly type: 'step'; readonly surface: 'leaves' | 'water' | 'snow' | 'wood'; readonly pace: Pace; readonly position: Vec3 }

export interface WarmUp { readonly settleSeconds: number; readonly waterSeconds: number }
const WARM_UP: WarmUp = { settleSeconds: 2.5, waterSeconds: 9 }

/** Start of the walk: left bank at location 1, where the first photo was taken. */
export const START = { x: 9.3, distance: -2.45, yaw: -1.64 } as const
/** Metres between two steps that can be heard. */
const STRIDE: Readonly<Record<Pace, number>> = { quiet: 0.6, walk: 0.78, run: 1.05 }
/** Ground beyond the diggable grid only has to catch things. */
const OUTER = { cell: 0.5, width: 9, overlap: 0.4 } as const
const WASH_SECONDS = 0.5
const ROOT_REACH = 0.3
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
const RECYCLE_SECONDS = 1
const RECYCLE_MARGIN = 2.5
const OUT_OF_SIGHT = 14

const solidOfBoulder = ({ variant, x, y, z, yaw, scale }: BoulderPlacement): Solid => {
  const shape = ITEM_SHAPES.rock[variant]!
  if (shape.kind !== 'rock') throw new Error('Boulders use rock shapes')
  const { radii } = shape
  return { kind: 'ellipsoid', center: vec3(x, y, z), rotation: quatFromYaw(yaw), radii: vec3(radii.x * scale, radii.y * scale, radii.z * scale), solidity: 0.97 }
}

export const viewDirection = (yaw: number, pitch: number): Vec3 =>
  vec3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))

/** The whole game without pictures or sound: fixed steps in, events out. */
export class Simulation {
  readonly physics = new PhysicsWorld()
  readonly ground = new Ground()
  readonly water: StreamWater
  readonly forest: Forest
  readonly snow = new SnowCaps()
  readonly ice: IceSheet
  readonly marks = new BootMarks()
  readonly player: Player
  readonly gear: Gear
  readonly footwork: Footwork
  readonly shovelId: number
  private env: EnvironmentState
  private target: EnvironmentState
  private events: readonly GameEvent[] = []
  private submerged: ReadonlyMap<number, number> = new Map()
  private readonly legs: Legs
  private legLoad = 1
  private nextStep = STRIDE.walk
  private stepLength: number = STRIDE.walk
  private steps = 0
  private clock = 0
  private untilRecycle = RECYCLE_SECONDS
  private untilWash = WASH_SECONDS
  private view: View = { eye: vec3(0, 0, 0), direction: vec3(0, 0, -1) }

  /** `shovelSpot` picks the hiding place of the shovel. */
  constructor(private readonly layout: Layout, settings: Settings, warmUp: WarmUp = WARM_UP, shovelSpot = 0) {
    this.env = this.target = targetEnvironment(settings)
    this.physics.addEditableGround(this.ground)
    const [inner, outer] = [WORLD.halfZ - OUTER.overlap, WORLD.halfZ + OUTER.width]
    for (const [minZ, maxZ] of [[-outer, -inner], [inner, outer]] as const) {
      this.physics.addGround(terrainHeight, { minX: WORLD.minX, maxX: WORLD.maxX, minZ, maxZ }, OUTER.cell)
    }
    this.addWoodAndTrees()
    for (const spawn of layout.items) this.spawnItem(spawn)
    this.shovelId = layout.items.length
    for (let t = 0; t < warmUp.settleSeconds; t += STEP) this.physics.step()
    this.physics.takeImpacts()
    this.hideShovel(shovelSpot)
    this.water = new StreamWater(this.ground, layout.wood, layout.boulders.map(solidOfBoulder))
    this.water.prefill(this.env.inflow, warmUp.waterSeconds)
    this.forest = new Forest(layout.trees)
    for (let i = 0; i < 60; i++) this.forest.update(0.5, { ...this.env, settling: true })
    this.player = new Player(this.physics, START.x, zAt(START.x, START.distance), (x, z) => this.ground.heightAt(x, z))
    this.gear = new Gear(this.physics, this.ground, (x, z) => this.obstacleAt(x, z), (event) => this.hearGear(event),
      ({ eye, direction }, reach) => branchOnRay(layout.trees, eye, direction, reach))
    this.legs = new Legs(this.physics)
    this.ice = new IceSheet(this.water.sim)
    this.footwork = new Footwork({ physics: this.physics, ground: this.ground, water: this.water.sim, ice: this.ice, marks: this.marks }, this.player,
      (event) => this.emit(event), (strike) => this.hearGear(strike))
  }

  private addWoodAndTrees(): void {
    for (const wood of this.layout.wood) {
      if (!wood.solid) continue
      wood.nodes.slice(1).forEach((b, i) => {
        const a = wood.nodes[i]!
        this.physics.addCapsule(a, b, (a.r + b.r) / 2, { type: 'wood' })
      })
    }
    for (const boulder of this.layout.boulders) this.physics.addBoulder(boulder)
    for (const tree of this.layout.trees) {
      if (tree.x < WORLD.minX || tree.x > WORLD.maxX || Math.abs(tree.z) > WORLD.halfZ + 9) continue
      for (const { a, b, radius } of trunkPieces(tree)) this.physics.addCapsule(a, b, radius, { type: 'tree', id: tree.id })
    }
  }

  private spawnItem({ id, kind, variant, scale, x, z, yaw }: ItemSpawn): Item {
    return this.physics.addItem({ id, kind, variant, scale }, vec3(x, terrainHeight(x, z) + 0.16 * scale + 0.06, z), quatFromYaw(yaw))
  }

  /** Stuck upright in the soil, as if somebody had just stopped working. */
  private hideShovel(n: number): void {
    const { shovelSpots } = this.layout
    const spot = shovelSpots[Math.abs(Math.floor(n)) % shovelSpots.length]!
    const upright = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 }
    const lean = { x: Math.sin(0.09), y: 0, z: 0, w: Math.cos(0.09) }
    const item = this.physics.items.get(this.shovelId)
      ?? this.physics.addItem({ id: this.shovelId, kind: 'shovel', variant: 0, scale: 1 }, vec3(0, 0, 0), upright)
    item.body.setBodyType(RAPIER.RigidBodyType.Fixed, false)
    item.body.setTranslation(vec3(spot.x, this.ground.heightAt(spot.x, spot.z) + 0.49, spot.z), false)
    item.body.setRotation(quatMultiply(quatFromYaw(spot.yaw), quatMultiply(lean, upright)), false)
  }

  /** Why nobody can dig here. */
  private obstacleAt(x: number, z: number): 'roots' | 'thicket' | null {
    if (!this.ground.canChange(x, z)) return 'thicket'
    const blocked = this.layout.trees.some((t) => {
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

  /** Digging and heaping leave no old marks and no ice behind. */
  private turnOver({ x, z }: Vec3): void {
    this.marks.erase(x, z, DIG.radius)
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
      this.water.sim.disturb(position.x, position.z, 0.12 + size, strength * 0.004)
      this.emit({ type: 'splash', itemId: null, position: vec3(position.x, surface, position.z), strength: Math.min(1, strength / 9), size })
      return
    }
    this.emit({ type: 'impact', surface: target.type === 'ground' || (target.type === 'stone' && tool === 'boot') ? 'ground' : target.type === 'stone' && tool === 'rock' ? 'stone' : 'wood', position, strength })
    if (target.type === 'tree') this.shakeTree(target.id, Math.min(0.9, BLOW.shake + mass * BLOW.shakePerKilogram), this.view.direction.x, this.view.direction.z)
  }

  get hands(): Hands { return this.gear.hands }
  /** The step that the player is making. A foot comes down exactly when it is heard. */
  get stride(): Stride {
    return { count: this.steps, length: this.stepLength, progress: clamp01(1 - (this.nextStep - this.player.distanceWalked) / this.stepLength) }
  }
  get environment(): EnvironmentState { return this.env }
  get targetEnvironment(): EnvironmentState { return this.target }
  get time(): number { return this.clock }
  configure(settings: Settings): void { this.target = targetEnvironment(settings) }

  /** Jump straight to the target weather, used when a session starts. */
  settleEnvironment(): void { this.env = this.target }

  takeEvents(): readonly GameEvent[] {
    const taken = this.events
    this.events = []
    return taken
  }

  private emit(...events: readonly GameEvent[]): void { this.events = [...this.events, ...events] }

  shakeTree(id: number, strength: number, x: number, z: number): void {
    const { drops, snow } = this.forest.shake(id, strength, x, z)
    this.emit({ type: 'shake', treeId: id, drops, snow, strength })
  }

  step(intent: MoveIntent, pitch: number): void {
    this.clock += STEP
    this.env = approachEnvironment(this.env, this.target, STEP)
    const { feet } = this.player
    // On a trunk above the stream the feet stay dry.
    const waterDepth = Math.max(0, Math.min(this.water.sim.depthAt(feet.x, feet.z), (this.water.sim.surfaceAt(feet.x, feet.z) ?? feet.y) - feet.y + WET_FEET))
    this.player.step(intent, STEP, { waterDepth, load: this.legLoad * this.hands.slowdown() * (1 - PACK_LOAD * weightOf(this.gear.backpack) / BACKPACK.maxWeight) })
    this.legLoad = this.legs.step(this.player, this.hands.item?.id ?? null, STEP)
    this.view = { eye: eyesAt(this.player.eye(1), intent.yaw, pitch), direction: viewDirection(intent.yaw, pitch) }
    this.gear.step(this.view, STEP)
    this.footwork.step(this.view, this.env, this.stride)
    this.moveWater()
    this.physics.step()
    this.reportImpacts(this.physics.takeImpacts())
    this.reportSteps(waterDepth)
    this.forest.update(STEP, { ...this.env, settling: false })
    this.snow.update(this.physics.items.values(), this.submerged, this.env, STEP)
    this.washSoil()
    this.recycle()
  }

  private washSoil(): void {
    this.untilWash -= STEP
    if (this.untilWash > 0) return
    this.untilWash = WASH_SECONDS
    const { sim } = this.water
    const v = [0, 0]
    this.ground.wash(WASH_SECONDS, {
      depth: (c) => sim.depth[c]!,
      speed: (c) => { sim.cellVelocity(c, v); return Math.hypot(v[0]!, v[1]!) },
    })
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
    for (const contact of applyWater(this.physics.items.values(), this.env.ice > 0.01 ? this.frozenField() : sim, STEP)) {
      wet.set(contact.itemId, contact.submerged)
      const item = this.physics.items.get(contact.itemId)
      const before = this.submerged.get(contact.itemId) ?? 0
      if (!item || before > 0.02 || contact.speed < 0.9) continue
      const size = Math.min(0.35, Math.cbrt(item.mass / 2450))
      const strength = Math.min(1, contact.speed * size * 1.4)
      sim.disturb(contact.position.x, contact.position.z, 0.12 + size, strength * 0.07)
      this.footwork.breakIce(contact.position.x, contact.position.z, ICE_FALL.radius + size, strength * ICE_FALL.force)
      this.emit({ type: 'splash', itemId: item.id, position: contact.position, strength, size })
    }
    this.submerged = wet
    sim.focusOn(this.player.feet.x)
    this.water.update(this.physics.items.values(), STEP, this.env.inflow)
  }

  private reportImpacts(impacts: readonly Impact[]): void {
    for (const { itemId, other, position, strength } of impacts) {
      if (strength < QUIET_IMPACT) continue
      const item = this.physics.items.get(itemId)
      const stone = item?.kind === 'rock' && other.type === 'item' && this.physics.items.get(other.id)?.kind === 'rock'
      this.emit({ type: 'impact', surface: other.type === 'ground' ? 'ground' : stone || (item?.kind === 'rock' && other.type === 'stone') ? 'stone' : 'wood', position, strength })
      if (other.type === 'tree' && item && strength > 2) {
        const v = item.body.linvel()
        const speed = Math.max(0.1, Math.hypot(v.x, v.z))
        this.shakeTree(other.id, Math.min(0.7, (strength * Math.min(2, item.mass + 0.3)) / IMPACT_SHAKE), -v.x / speed, -v.z / speed)
      }
    }
  }

  private reportSteps(waterDepth: number): void {
    const { player } = this
    if (player.distanceWalked < this.nextStep) return
    this.stepLength = STRIDE[player.pace]
    this.nextStep = player.distanceWalked + this.stepLength
    this.steps++
    const { feet } = player
    const surface = player.standsOnWood ? 'wood' : waterDepth > 0.02 ? 'water' : this.env.snowCover > 0.4 ? 'snow' : 'leaves'
    if (surface === 'water') this.water.sim.disturb(feet.x, feet.z, 0.18, 0.012)
    this.emit({ type: 'step', surface, pace: player.pace, position: feet })
  }

  /** The only shovel must never be lost for good. */
  private returnShovel(): void {
    const item = this.physics.items.get(this.shovelId)
    if (!item || !item.body.isEnabled() || !item.body.isDynamic()) return
    const p = item.body.translation()
    if (p.x > WORLD.maxX - RECYCLE_MARGIN || p.x < WORLD.minX + RECYCLE_MARGIN || p.y < this.ground.heightAt(p.x, p.z) - 1.5) this.hideShovel(0)
  }

  /** What floats away or leaves the world comes back where it started, out of sight. */
  private recycle(): void {
    this.untilRecycle -= STEP
    if (this.untilRecycle > 0) return
    this.untilRecycle = RECYCLE_SECONDS
    const { feet } = this.player
    this.returnShovel()
    for (const spawn of this.layout.items) {
      const item = this.physics.items.get(spawn.id)
      if (!item || !item.body.isEnabled() || this.hands.item?.id === item.id) continue
      const p = item.body.translation()
      const lost = p.x > WORLD.maxX - RECYCLE_MARGIN || p.x < WORLD.minX + RECYCLE_MARGIN || p.y < this.ground.heightAt(p.x, p.z) - 1.5
      if (!lost || (p.y > -20 && Math.hypot(spawn.x - feet.x, spawn.z - feet.z) < OUT_OF_SIGHT)) continue
      item.body.setTranslation(vec3(spawn.x, this.ground.heightAt(spawn.x, spawn.z) + 0.3, spawn.z), true)
      item.body.setLinvel(vec3(0, 0, 0), true)
      item.body.setAngvel(vec3(0, 0, 0), true)
    }
  }
}
