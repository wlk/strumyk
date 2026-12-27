import type { EnvironmentState } from '../config/environment'
import { add, scale, sub, vec3, type Vec3 } from '../core/math'
import { FILTER, STEP, type PhysicsWorld } from '../physics/physicsWorld'
import type { Swing } from '../player/figure'
import { footingAround } from '../player/footing'
import { Gait, turnBetween, type FootPose, type Stride } from '../player/gait'
import type { View } from '../player/hands'
import { aheadOf } from '../player/head'
import { findKickTarget, Kick, KICK, type KickTarget } from '../player/kick'
import type { Player } from '../player/player'
import { SIDES, SOLE, type Side } from '../player/skeleton'
import { BOOT, FLOODED, imprint, type BootMarks, type Footfall, type Imprint } from '../sim/bootMarks'
import type { IceSheet } from '../sim/iceSheet'
import { looseDepth } from '../sim/litter/looseDepth'
import type { WaterSim } from '../sim/waterSim'
import { isSheltered } from '../world/daylight'
import type { Ground } from '../world/ground'
import { terrainMasks } from '../world/terrain'
import type { Strike } from './gear'

/** What boots, blows and falling things do to the ice. `strength` 0..1; `opened` says that water shows. */
export interface IceEvent { readonly type: 'ice'; readonly position: Vec3; readonly strength: number; readonly opened: boolean }
/** What this player did to ice and soft ground, for the others in the room to repeat. */
export type FootDeed =
  | { readonly type: 'ice'; readonly x: number; readonly z: number; readonly radius: number; readonly force: number }
  | { readonly type: 'mark'; readonly footfall: Footfall; readonly print: Imprint }
/** A boot sweeps through fallen leaves that are so deep, metres. */
export interface LeavesEvent { readonly type: 'leaves'; readonly position: Vec3; readonly depth: number }
export type FootworkEvent = IceEvent | LeavesEvent | { readonly type: 'swing' } | { readonly type: 'splash'; readonly itemId: null; readonly position: Vec3; readonly strength: number; readonly size: number }

export interface Terrain { readonly physics: PhysicsWorld; readonly ground: Ground; readonly water: WaterSim; readonly ice: IceSheet; readonly marks: BootMarks }

/** The weight of the player on one boot, walking and after a jump. */
const TREAD = { radius: 0.3, walk: 1.5, landing: 2.4 } as const
/** Seconds in the air that make a jump. */
const JUMP = 0.25
/** Ice that is worth a kick, a sound and a hint. */
const SOLID = 0.3
/** Soil that was dug or heaped up is bare, metres of change. */
const TURNED = 0.01
/** A foot that lands further below or above the body than this did not land on the ground. */
const LEVEL = 0.4
/** The slope is measured across this much ground around the foot, metres. */
const SLOPE = 0.12
/** A foot that moved less than this still stands in its own print: metres and radians. */
const SAME_PLACE = { metres: 0.03, radians: 0.1 } as const
/** Where a kick goes when there is nothing to hit, seen from the feet. */
const AIR = { ahead: 0.6, up: 0.4 } as const
/** The same with leaves ahead: the boot goes `through` them where they are counted. Fewer than this are not worth a kick, metres. */
const SWEEP = { ahead: 0.86, up: 0.3, through: 0.5, least: 0.015 } as const
const DOWN = vec3(0, -1, 0)
/** Speed of the boot and the most that it can give to what it hits, m/s. */
const PUSH = { speed: 7, most: 4, lift: 0.25 } as const
const KICK_SPLASH = { strength: 0.22, size: 0.14 } as const

const isSamePlace = (before: FootPose | undefined, now: FootPose): boolean => !!before
  && Math.hypot(now.at.x - before.at.x, now.at.z - before.at.z) < SAME_PLACE.metres && Math.abs(turnBetween(before.yaw, now.yaw)) < SAME_PLACE.radians

/** What the feet do to the forest: marks in soft ground, holes in the ice, and kicks. */
export class Footwork {
  private readonly leg = new Kick()
  private readonly gait = new Gait()
  /** Where each foot came down last. */
  private planted: Readonly<Partial<Record<Side, FootPose>>> = {}
  private aim: Vec3 = vec3(0, 0, 0)
  private sweeps = false
  private env: EnvironmentState | null = null
  private airborne = 0
  private view: View = { eye: vec3(0, 0, 0), direction: vec3(0, 0, -1) }

  constructor(
    private readonly terrain: Terrain, private readonly player: Player,
    private readonly emit: (event: FootworkEvent) => void,
    /** A kick that hit something other than ice. */
    private readonly hit: (strike: Strike) => void,
    private readonly did: (deed: FootDeed) => void = () => {},
  ) {}

  /** The kick that is going on. */
  get swing(): Swing | null {
    const { stretch, swingsOut } = this.leg
    // On its way back the boot is lifted, or it would sweep the leaves back as well.
    return stretch > 0 ? { stretch, at: this.aim, floor: this.sweeps && swingsOut ? this.floorAt : null } : null
  }

  private readonly floorAt = (x: number, z: number): number => this.terrain.ground.nearHeight(x, z)

  private get canKick(): boolean { return !this.player.isClimbing && !this.player.isCrouching }

  /** Where a boot that does not hit anything goes through the leaves. */
  private get leafy(): Vec3 { return add(this.player.feet, scale(aheadOf(this.yaw), SWEEP.through)) }

  /** How deep the leaves are that a kick at nothing else would throw up, metres. */
  leavesAhead(): number {
    if (!this.env || !this.canKick || !this.player.isGrounded) return 0
    const { x, z } = this.leafy
    const depth = looseDepth(x, z, this.terrain, this.env)
    return depth < SWEEP.least ? 0 : depth
  }

  /** Swing a leg at whatever is ahead. */
  kick(): void {
    if (!this.canKick || !this.leg.start()) return
    const target = this.kickTarget()
    const depth = target ? 0 : this.leavesAhead()
    this.sweeps = depth > 0
    this.aim = this.aimAt(target)
    this.emit({ type: 'swing' })
    if (this.sweeps) this.emit({ type: 'leaves', position: this.leafy, depth })
  }

  /** Where the middle of the boot goes: on top of ice, and up to a thing with the toes. */
  private aimAt(target: KickTarget | null): Vec3 {
    const { feet } = this.player
    const ahead = aheadOf(this.yaw)
    if (target) return target.type === 'ice' ? target.position : sub(target.position, scale(ahead, BOOT.length / 2))
    if (!this.sweeps) return add(feet, vec3(ahead.x * AIR.ahead, AIR.up, ahead.z * AIR.ahead))
    const { x, z } = add(feet, scale(ahead, SWEEP.ahead))
    return vec3(x, this.floorAt(x, z) + SWEEP.up, z)
  }

  /** What a kick would hit now. */
  kickTarget(): KickTarget | null {
    if (!this.canKick) return null
    const { physics, water, ice } = this.terrain
    const target = findKickTarget(physics, { ...this.view, feet: this.player.feet }, (x, z) => (ice.coverAt(x, z) > SOLID ? water.surfaceAt(x, z) : null))
    // A bank full of leaves is not in the way: the boot goes up along it.
    return target?.type === 'thing' && target.owner.type === 'ground' && this.leavesAhead() > 0 ? null : target
  }

  step(view: View, env: EnvironmentState, stride: Stride): void {
    const { ice, marks, water } = this.terrain
    this.view = view
    this.env = env
    ice.update(env.ice, STEP)
    marks.update(env, (x, z) => water.depthAt(x, z), STEP)
    if (this.leg.step(STEP)) this.land()
    this.walk(env, stride)
  }

  /** The same gait that moves the visible boots, so that the marks lie under them. */
  private walk(env: EnvironmentState, stride: Stride): void {
    const { player, gait } = this
    const { feet, motion, isGrounded: grounded } = player
    gait.update({ feet, yaw: this.yaw, motion, grounded, stride, footing: footingAround(this.terrain.physics, feet) }, STEP)
    if (!grounded) { this.airborne += STEP; return }
    const landed = this.airborne > JUMP
    this.airborne = 0
    for (const side of SIDES) {
      const foot = gait.foot(side)
      if (!landed && (!gait.stands(side) || isSamePlace(this.planted[side], foot))) continue
      this.planted = { ...this.planted, [side]: foot }
      this.tread(foot, side, env, landed ? TREAD.landing : TREAD.walk)
    }
  }

  private get yaw(): number { return Math.atan2(-this.view.direction.x, -this.view.direction.z) }

  /** A foot comes down. */
  private tread({ at, yaw }: FootPose, side: Side, env: EnvironmentState, weight: number): void {
    const { physics, ground, water, marks } = this.terrain
    const { feet } = this.player
    const { x, z } = add(at, scale(aheadOf(yaw), SOLE))
    if (Math.abs(ground.heightAt(x, z) - feet.y) > LEVEL) return
    // Trunks, stones and branches take no marks, and keep the foot off the ice.
    const below = physics.castRay(vec3(x, feet.y + LEVEL, z), DOWN, 2 * LEVEL, FILTER.walk)
    if (below?.owner.type !== 'ground') return
    const depth = water.depthAt(x, z)
    if (depth > FLOODED) {
      this.breakIce(x, z, TREAD.radius, weight)
      return
    }
    const { sand, soil } = terrainMasks(x, z)
    const bare = Math.abs(ground.changeAt(x, z)) > TURNED ? 1 : Math.max(sand, soil)
    const rise = (dx: number, dz: number): number => (ground.heightAt(x + dx, z + dz) - ground.heightAt(x - dx, z - dz)) / (2 * SLOPE)
    const snowCover = isSheltered(vec3(x, feet.y, z)) ? 0 : env.snowCover
    const print = imprint({ bare, steepness: Math.hypot(rise(SLOPE, 0), rise(0, SLOPE)), depth, snowCover, wetness: env.wetness })
    if (!print) return
    marks.add({ x, z, yaw, side }, print)
    this.did({ type: 'mark', footfall: { x, z, yaw, side }, print })
  }

  /** Whatever comes down on the stream breaks its ice. Returns whether there was any. `own` is false for what another player broke. */
  breakIce(x: number, z: number, radius: number, force: number, own = true): boolean {
    const { ice, water } = this.terrain
    const { met, opened } = ice.strike(x, z, radius, force)
    if (own && met > 0) this.did({ type: 'ice', x, z, radius, force })
    if (met < SOLID) return false
    this.emit({ type: 'ice', position: vec3(x, water.surfaceAt(x, z) ?? this.player.feet.y, z), strength: Math.min(1, met * force * 0.6), opened: opened > 0 })
    return true
  }

  private land(): void {
    const target = this.kickTarget()
    if (!target) return
    if (target.type === 'thing') this.kickThing(target.owner, target.position)
    else {
      const { x, z } = target.position
      const { ice, water } = this.terrain
      this.breakIce(x, z, KICK.radius, KICK.force)
      if (ice.coverAt(x, z) > SOLID) return
      water.disturb(x, z, KICK.radius * 0.5, 0.012)
      this.emit({ type: 'splash', itemId: null, position: target.position, ...KICK_SPLASH })
    }
  }

  private kickThing(target: Strike['target'], position: Vec3): void {
    const { direction } = this.view
    const item = target.type === 'item' ? this.terrain.physics.items.get(target.id) : undefined
    if (item?.body.isDynamic()) {
      const flat = Math.max(1e-6, Math.hypot(direction.x, direction.z))
      const way = vec3(direction.x / flat, PUSH.lift, direction.z / flat)
      item.body.applyImpulseAtPoint(scale(way, Math.min(KICK.mass * PUSH.speed, item.mass * PUSH.most)), position, true)
    }
    this.hit({ type: 'strike', target, position, tool: 'boot', mass: KICK.mass })
  }
}
