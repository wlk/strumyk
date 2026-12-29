import type { EnvironmentState } from '../config/environment'
import { add, clamp, dot, lerp3, moveToward, scale, smoothstep, sub, turnBetween, vec3, type Vec3 } from '../core/math'
import { FILTER, STEP, type Owner, type PhysicsWorld } from '../physics/physicsWorld'
import { awayFrom, isBoulderAtBoot, soleOn } from '../player/bootOnRock'
import type { Under } from '../player/dirt'
import type { Footing } from '../player/foothold'
import { footingAround } from '../player/footing'
import { Gait, LAST_STEP, standingAt, type FootPose, type KickingLeg, type Lunge, type Stride } from '../player/gait'
import type { View } from '../player/hands'
import { aheadOf, rightOf } from '../player/head'
import { findKickTarget, Kick, KICK, kickTimes, type KickTarget } from '../player/kick'
import { kickedTip } from '../player/kickedBoot'
import { begin, goOn, pushOf, type Push } from '../player/kickedThing'
import { headDuring, kickedBody, type Swing } from '../player/kickPose'
import type { Pushable } from '../player/shoving'
import { ONTO_ICE, RESPONSE, SPEED, type Carrying, type Player } from '../player/player'
import { SIDES, SOLE, type Side } from '../player/skeleton'
import type { DrivenStep } from '../player/steps'
import { FLOODED, imprint, stain, type BootMarks, type Footfall, type Imprint } from '../sim/bootMarks'
import { CARRIES, THROUGH, WEIGHT, type IceLoad, type IceSheet } from '../sim/iceSheet'
import { looseDepth } from '../sim/litter/looseDepth'
import type { WaterSim } from '../sim/waterSim'
import { isSheltered } from '../world/daylight'
import type { Ground } from '../world/ground'
import { mireAt } from '../world/mires'
import { terrainMasks } from '../world/terrain'
import type { Strike, SwingEvent } from './gear'

/** What boots, blows and falling things do to the ice. `strength` 0..1: how hard it was hit and how much of it cracked; `opened` says that water shows. */
export interface IceEvent { readonly type: 'ice'; readonly position: Vec3; readonly strength: number; readonly opened: boolean }
/** What this player did to ice and soft ground, for the others in the room to repeat. */
export type FootDeed =
  | { readonly type: 'ice'; readonly x: number; readonly z: number; readonly radius: number; readonly force: number; readonly load: IceLoad }
  | { readonly type: 'mark'; readonly footfall: Footfall; readonly print: Imprint }
/** A boot sweeps through fallen leaves that are so deep, metres. */
export interface LeavesEvent { readonly type: 'leaves'; readonly position: Vec3; readonly depth: number }
export type FootworkEvent = IceEvent | LeavesEvent | SwingEvent | { readonly type: 'splash'; readonly itemId: null; readonly position: Vec3; readonly strength: number; readonly size: number }

export interface Terrain {
  readonly physics: PhysicsWorld
  readonly ground: Ground
  readonly water: WaterSim
  readonly ice: IceSheet
  readonly marks: BootMarks
  /** Whether rain does not get to a place. Left out, only the roof of the tower keeps it away. */
  readonly keepsDry?: (place: Vec3) => boolean
}

/** How deep a sole sinks into the deepest mud, and how much higher than the ground something is that lies on it, metres. */
const SINKS = 0.045
const ON_THINGS = 0.03
/** The ice feels a boot this far around it, metres. */
const TREAD = 0.3
/**
 * How loud ice is: so much for every kick of force that meets it, and so much more when all of it cracks.
 * Under a weight there is no knock, and what gives way is thin: it is quieter.
 */
const CRACKING = { blow: 0.25, harm: 0.8, weight: 0.35 } as const
/** A leg that goes through the ice: how hard and how big the splash is, metres. */
const PLUNGE = { strength: 0.3, size: 0.16 } as const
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
/** What stays where it is, and so shows the prints of muddy boots. Loose things roll away. */
const STAINED: ReadonlySet<Owner['type']> = new Set(['wood', 'planks', 'stone'])
/**
 * How much mud a boot takes up from bare earth and from soil that was turned over, 0..1, and between which wetness of the ground
 * it does. What comes from below is always at least so damp.
 */
const STICKY = { earth: 0.45, turned: 0.9, wet: [0.25, 0.8], below: 0.6 } as const
/** More snow than this wipes a boot, 0..1. */
const SNOWY = 0.3
/** A foot that moved less than this still stands in its own print: metres and radians. */
const SAME_PLACE = { metres: 0.03, radians: 0.1 } as const
/** Where the middle of the sole goes in a kick when there is nothing to hit, seen from the feet. */
const AIR = { ahead: 0.75, up: 0.3 } as const
/** The same with leaves ahead, above the ground there: the boot goes `through` them where they are counted. Fewer than this are not worth a kick, metres. */
const SWEEP = { ahead: 0.7, up: 0.2, through: 0.5, least: 0.015 } as const
/**
 * Water that a kick sweeps through like leaves, metres: less only wets the sole, more stops the leg. `above`: whoever stands further above
 * it than that kicks the air. `up`: the boot ends lower over the ground than among leaves, or it would pass above a puddle. `ahead`: where
 * it looks for water, puddles are small.
 */
const WADED = { least: 0.02, deepest: 0.45, above: 0.08, up: 0.05, ahead: [0.35, 0.5, 0.65, 0.8] } as const
/** The toe cap hits a thing: seen from it, the middle of the sole is this far behind and below, but above the ground. Metres. */
const TOE_CAP = { ahead: 0.125, up: 0.07, clear: 0.02 } as const
/** It goes this far into the ice, metres. */
const INTO_ICE = 0.04
/** Until the boot lands it follows the view and the thing, but no faster than this, m/s. */
const FOLLOWS = 6
/** One leg cannot carry a body that is faster than this, m/s. Slower than `standing` they kick with the right leg. */
const PACE = { kicking: 0.7, standing: 0.3 } as const
/** The foot that carries the body of a walker may be so much less far ahead when a kick begins than it should, and so far behind when it is over, metres. */
const CARRYING = { lessAhead: 0.1, behind: 0.24 } as const
/** Nobody kicks across the other leg at what is further than this on its side, metres. */
const CROSSED = 0.08
const NOWHERE = vec3(0, 0, 0)
const DOWN = vec3(0, -1, 0)
const KICK_SPLASH = { strength: 0.22, size: 0.14 } as const

const otherThan = (side: Side): Side => (side === 'left' ? 'right' : 'left')
const isSamePlace = (before: FootPose | undefined, now: FootPose): boolean => !!before
  && Math.hypot(now.at.x - before.at.x, now.at.z - before.at.z) < SAME_PLACE.metres && Math.abs(turnBetween(before.yaw, now.yaw)) < SAME_PLACE.radians

/** What the feet do to the forest: marks in soft ground, holes in the ice, and kicks. */
export class Footwork {
  private readonly leg = new Kick()
  private readonly gait = new Gait()
  /** Where each foot came down last. */
  private planted: Readonly<Partial<Record<Side, FootPose>>> = {}
  /** Where the kick goes, now and one step ago, how far that is above the ground, and what kind of a kick it is. */
  private aim: readonly [now: Vec3, before: Vec3] = [NOWHERE, NOWHERE]
  private over = 0
  /** It sweeps low through water. Decided as it begins. */
  private wades = false
  private manner: KickingLeg & Pick<Swing, 'walking' | 'from' | 'goesOn'> = { side: 'right', onto: null, walking: false, from: 'behind', goesOn: 1 }
  /** Steps of a walk go on with the legs during a kick, and not with the way: this part of what was left of the step was done just now. Null while nobody kicks. */
  private stepped: number | null = null
  /** What the boot is still pushing along. */
  private push: Push | null = null
  /** The rock that a sole is set against. */
  private against: Pushable | null = null
  private airborne = 0
  private env: EnvironmentState | null = null
  private view: View = { eye: vec3(0, 0, 0), direction: vec3(0, 0, -1) }

  constructor(
    private readonly terrain: Terrain, private readonly player: Player,
    private readonly emit: (event: FootworkEvent) => void,
    /** A kick that hit something other than ice. */
    private readonly hit: (strike: Strike) => void,
    private readonly did: (deed: FootDeed) => void = () => {},
    /** A boot comes down there: tells how much mud it leaves, 0..1. */
    private readonly soles: (side: Side, under: Under) => number = () => 0,
  ) {}

  /** The kick that is going on, between the last two steps. */
  swingAt(alpha = 1): Swing | null {
    const { manner, over, aim: [now, before] } = this
    const kick = this.leg.at(alpha)
    return kick && { ...manner, ...kick, at: lerp3(before, now, alpha), over }
  }
  /** The head of somebody who kicks goes over the other leg, and along to what is further away. */
  leanAt(alpha = 1): Vec3 {
    const kick = this.swingAt(alpha)
    return kick ? headDuring(kickedBody(kick, this.player.feetAt(alpha), this.yaw), this.yaw) : NOWHERE
  }
  /** The step of a leg that is busy with a kick, or was until just now. */
  get drivenStep(): DrivenStep | null {
    return this.leg.at() || this.stepped !== null ? { side: this.manner.side, share: this.stepped, pace: SPEED[this.player.pace] } : null
  }

  /** How fast the body may go in this direction, m/s: during a kick it gets no further beyond the leg that carries it than this one reaches. */
  speedLimit(way: Vec3): number {
    const { leg, gait, manner: { side, onto }, player } = this
    const kick = leg.at()
    if (!kick) return Infinity
    const other = otherThan(side)
    const foot = onto && !gait.stands(other) ? onto : gait.foot(other).at
    return clamp((dot(sub(foot, player.feet), way) + CARRYING.behind) / Math.max(STEP, this.seconds - kick.time), 0, PACE.kicking)
  }

  /** How long this kick takes. */
  private get seconds(): number { return kickTimes(this.manner.goesOn).seconds }
  /** With both feet on something, and neither up on a trunk, down on the heels nor on a seat. */
  get canKick(): boolean { return this.gait.isPlaced && !this.player.isClimbing && !this.player.isCrouching && !this.player.isSitting }

  /** The tip of the boot that goes ahead in a kick at things, leaves or nothing, one step after the other. Null for a stamp on the ice, and for a sole that is set against a rock. */
  get kickedTip(): Vec3 | null {
    const [kick, { from, side }] = [this.swingAt(), this.manner]
    if (!kick || kick.time < KICK.swings || from === 'above' || from === 'against') return null
    return kickedTip(kick, this.gait.foot(side), this.player.feet, this.yaw)
  }

  /** Where a boot that does not hit anything goes through the leaves. */
  private get leafy(): Vec3 { return add(this.player.feet, scale(aheadOf(this.yaw), SWEEP.through)) }

  /** How deep the leaves are that a kick at nothing else would throw up, metres. */
  leavesAhead(): number {
    if (!this.env || !this.canKick || !this.player.isGrounded) return 0
    const { x, z } = this.leafy
    const depth = looseDepth(x, z, this.terrain, this.env)
    return depth < SWEEP.least ? 0 : depth
  }

  /** Whether there is water for a kick at nothing else. */
  private get wadesAhead(): boolean {
    const [{ water, ice }, { feet }, way] = [this.terrain, this.player, aheadOf(this.yaw)]
    return WADED.ahead.some((ahead) => {
      const { x, z } = add(feet, scale(way, ahead))
      const [surface, depth] = [water.surfaceAt(x, z), water.depthAt(x, z)]
      return surface !== null && depth > WADED.least && depth < WADED.deepest && surface > feet.y - WADED.above && ice.coverAt(x, z) < SOLID
    })
  }

  /** Swing a leg at whatever is ahead. One that `waits` only goes back, until `kickOn` or `keepLeg`. Returns false if no leg is free for it. */
  kick(waits = false): boolean {
    if (!this.canKick || !this.leg.start(waits ? 'waits' : 'kicks')) return false
    const target = this.kickTarget()
    this.wades = this.wadesAhead
    const sweeps = this.sweepsAt(target)
    const [aim, goesOn] = [this.aimAt(target, sweeps), this.goesOnAfter(target)]
    this.aim = [aim, aim]
    this.push = null
    this.manner = { ...this.legFor(target, kickTimes(goesOn).seconds), walking: this.player.speed >= PACE.standing, from: sweeps ? 'along' : target?.type === 'ice' ? 'above' : 'behind', goesOn }
    return true
  }

  /**
   * Whoever stands kicks with the right leg, or with the left one what is on that side. Whoever walks does it with the leg that is
   * behind. The other one has to be so far ahead that the body gets no further than that beyond it until the kick is over: if it is
   * not, one more quick step brings it there.
   */
  private legFor(target: KickTarget | null, seconds: number): KickingLeg {
    const { player: { feet, motion, speed, isGrounded }, gait, yaw } = this
    if (speed < PACE.standing) return { side: target && dot(sub(target.position, feet), rightOf(yaw)) < -CROSSED ? 'left' : 'right', onto: null }
    const way = scale({ ...motion, y: 0 }, 1 / speed)
    const ahead = (side: Side): number => dot(sub(gait.foot(side).at, feet), way)
    const [front, behind]: readonly [Side, Side] = ahead('left') > ahead('right') ? ['left', 'right'] : ['right', 'left']
    const half = (Math.min(speed, PACE.kicking) * seconds + Math.max(0, speed - PACE.kicking) / RESPONSE) / 2
    const isThere = gait.stands(front) && ahead(front) > half - CARRYING.lessAhead
    if (isThere || !isGrounded) return { side: behind, onto: null }
    const steps = gait.stands(front) ? behind : front
    return { side: steps === front ? behind : front, onto: standingAt(steps, add(feet, scale(way, half)), yaw) }
  }

  kickOn(): void { this.leg.goOn('kicks') }
  /** No kick after all: a leg that waits goes back to where it stood. */
  keepLeg(): void { if (this.leg.isWaiting) this.leg.giveUp() }

  /** Whether a boot can lean against something that belongs to the ground. */
  get meetsBoulder(): boolean { return this.canKick && isBoulderAtBoot(this.terrain.physics, this.player.feet, this.yaw) }
  /** Where a sole would be against this rock, for somebody who stands here. */
  soleOn(rock: Pushable): Vec3 | null {
    const { terrain: { physics, ground }, player: { feet } } = this
    const { x, z } = rock === 'boulder' ? feet : rock.body.worldCom()
    return soleOn(physics, rock, feet, rock === 'boulder' ? feet.y : ground.heightAt(x, z), awayFrom(feet, rock, this.yaw))
  }
  /** Set a boot against a rock, until `takeOff`: the leg that waits for that, or else one that is free. Returns whether there is one. */
  setAgainst(rock: Pushable): boolean {
    const at = this.canKick ? this.soleOn(rock) : null
    const { isWaiting } = this.leg
    if (!at || (!isWaiting && !this.leg.start('pushes'))) return false
    if (isWaiting) this.leg.goOn('pushes')
    else {
      this.aim = [at, at]
      this.manner = { ...this.manner, ...this.legFor({ type: 'thing', owner: { type: 'stone' }, position: at }, kickTimes(0).seconds), walking: this.player.speed >= PACE.standing }
    }
    this.against = rock
    this.push = null
    this.manner = { ...this.manner, from: 'against', goesOn: 0 }
    return true
  }
  /** Whether the sole is on the rock, or still on its way there. Null if no boot is set against anything. */
  get isAgainst(): boolean | null { return this.against && (this.leg.at()?.time ?? 0) >= KICK.lands }
  /** The foot goes back to the ground. */
  takeOff(): void {
    if (!this.against) return
    if (this.isAgainst) this.leg.goOn('kicks')
    else this.leg.giveUp()
    this.against = null
  }

  /** The leg goes on, before the hands follow the rest of the body. Whoever walks or turns meanwhile still hits what is ahead of them. */
  swing(): void {
    if (!this.canKick) {
      this.leg.giveUp()
      this.against = null
    }
    const kick = this.leg.at()
    this.stepped = kick && kick.share === 1 ? Math.min(1, STEP / ((this.manner.onto && kick.time < LAST_STEP ? LAST_STEP : this.seconds) - kick.time)) : null
    // Whoever takes the thing away meanwhile has it.
    this.push = kick && this.push && !this.terrain.physics.isTaken(this.push.item.id) ? goOn(this.push, STEP) : null
    if (!kick) return
    this.aim = [this.aim[0], this.aim[0]]
    if (this.against) this.followRock(this.against)
    else if (kick.time < KICK.lands && this.manner.from !== 'against') this.follow(this.kickTarget())
    const moment = this.leg.step(STEP, this.seconds)
    if (this.manner.from === 'against') return
    if (moment === 'swings') this.whirl()
    if (moment === 'lands') this.land()
  }

  /** Until it lands the boot goes where the target is by now. A stamp only ends in the ice as long as there is some: its owner may have turned away. */
  private follow(target: KickTarget | null): void {
    // Leaves lie in patches, and so does water: a boot that set out through them does not jump up where a walker comes to the end of one.
    const at = moveToward(this.aim[1], this.aimAt(target, !target && this.manner.from === 'along'), FOLLOWS * STEP)
    this.aim = [at, this.aim[1]]
    this.manner = { ...this.manner, goesOn: this.goesOnAfter(target) }
    this.over = target?.type === 'ice' ? INTO_ICE : Math.max(0, at.y - this.terrain.ground.heightAt(at.x, at.z))
  }

  /** The sole stays on the rock that it pushes. */
  private followRock(rock: Pushable): void {
    const at = moveToward(this.aim[1], this.soleOn(rock) ?? this.aim[1], FOLLOWS * STEP)
    this.aim = [at, this.aim[1]]
    this.over = Math.max(0, at.y - this.terrain.ground.heightAt(at.x, at.z))
  }

  /** The boot is on its way: it can be heard, and so can the leaves that it goes through. */
  private whirl(): void {
    this.emit({ type: 'swing', by: 'boot' })
    const [target, depth] = [this.kickTarget(), this.leavesAhead()]
    // Things lie among leaves: the boot goes through those as well.
    if (depth > 0 && target?.type !== 'ice') this.emit({ type: 'leaves', position: this.leafy, depth })
  }

  /** Whoever meets nothing else kicks through the leaves, or through the water. */
  private sweepsAt(target: KickTarget | null): boolean { return !target && (this.leavesAhead() > 0 || this.wades) }

  /** Where the middle of the sole goes: on top of ice, up to a thing with the toes, or through leaves and up again. */
  private aimAt(target: KickTarget | null, sweeps: boolean): Vec3 {
    const [{ ground }, { feet }, ahead] = [this.terrain, this.player, aheadOf(this.yaw)]
    if (target?.type === 'ice') return target.position
    const { x, y, z } = target ? sub(target.position, scale(ahead, TOE_CAP.ahead)) : add(feet, scale(ahead, sweeps ? SWEEP.ahead : AIR.ahead))
    if (sweeps) return vec3(x, ground.heightAt(x, z) + (this.wades ? WADED.up : SWEEP.up), z)
    return vec3(x, target ? Math.max(y - TOE_CAP.up, ground.heightAt(x, z) + TOE_CAP.clear) : Math.max(y, ground.heightAt(x, z)) + AIR.up, z)
  }

  /** What a kick would hit now. */
  kickTarget(): KickTarget | null {
    if (!this.canKick) return null
    const { physics, water, ice } = this.terrain
    const target = findKickTarget(physics, { direction: this.view.direction, eye: this.player.eye(), feet: this.player.feet }, (x, z) => (ice.coverAt(x, z) > SOLID ? water.surfaceAt(x, z) : null))
    // A bank full of leaves is not in the way: the boot goes up along it.
    return target?.type === 'thing' && target.owner.type === 'ground' && this.leavesAhead() > 0 ? null : target
  }

  /** `lunge` puts one foot forward while the player bends down for something. */
  step(view: View, env: EnvironmentState, stride: Stride, lunge: Lunge | null = null): void {
    const { ice, marks } = this.terrain
    this.view = view
    this.env = env
    ice.update(env.ice, STEP)
    marks.update(env, this.waterOver, STEP, this.terrain.keepsDry)
    this.walk(env, stride, lunge)
  }

  /** Water above the ground, or above a thing that is so high there, metres. */
  private readonly waterOver = (x: number, z: number, on: number | null): number => {
    const { water } = this.terrain
    return on === null ? water.depthAt(x, z) : Math.max(0, (water.surfaceAt(x, z) ?? -Infinity) - on)
  }

  /** The same gait that moves the visible boots, so that the marks lie under them. */
  private walk(env: EnvironmentState, stride: Stride, lunge: Lunge | null): void {
    const { player, gait } = this
    const { motion, isGrounded: grounded } = player
    const feet = player.feetAt(1)
    gait.update({ feet, yaw: this.yaw, motion, grounded, stride, footing: this.footingAround(feet, player.standsOnIce), lunge, climb: player.climbAt(), crouch: player.crouchAt(), kick: this.leg.at() && this.manner, seat: player.seatAt() }, STEP)
    if (!grounded) { this.airborne += STEP; return }
    const landed = this.airborne > JUMP
    this.airborne = 0
    for (const side of SIDES) {
      const foot = gait.foot(side)
      // Whoever runs lands on one foot, and the other one goes on.
      if (landed ? !gait.lands(side) : !gait.stands(side) || isSamePlace(this.planted[side], foot)) continue
      this.planted = { ...this.planted, [side]: foot }
      this.tread(foot, side, env, landed ? WEIGHT.landing : WEIGHT.step)
    }
  }

  /** Ice that carries a walker: its height at a place, or null. The body of the player stands on the same. */
  readonly carrying: Carrying = (x, z, onIt) => {
    const { ice, water } = this.terrain
    return ice.coverAt(x, z) > (onIt ? CARRIES.still : CARRIES.onto) ? water.surfaceAt(x, z) : null
  }

  /**
   * What a boot can stand on around feet that are here: the ground, things, and ice that carries. Where it is broken the
   * leg goes down to the bed, and in deep mud the sole sinks in. The bodies that are drawn ask the same, or their legs reach
   * through the ice. `onIt`: whether these feet are on the ice already. Of another player only the height of the feet tells.
   */
  footingAround(feet: Vec3, onIt: boolean = this.isOnIce(feet)): Footing {
    const solid = footingAround(this.terrain.physics, feet)
    if (!this.terrain.ice.isFrozen) return this.sinking(solid)
    return (x, z) => {
      const [below, ice] = [solid(x, z), this.carrying(x, z, onIt)]
      return ice !== null && ice > (below ?? -Infinity) && ice - feet.y < ONTO_ICE ? ice : below
    }
  }

  /**
   * How far a sole sinks into the mud at a place, metres. Only the boots do: the player walks over it as over any other ground,
   * neither slower nor lower. Frozen mud is hard, and so is soil that somebody heaped on it or dug out of it.
   */
  sinksAt(x: number, z: number): number { return this.terrain.ice.isFrozen || this.isTurned(x, z) ? 0 : SINKS * mireAt(x, z) }

  private isTurned(x: number, z: number): boolean { return Math.abs(this.terrain.ground.changeAt(x, z)) > TURNED }

  /** Things that lie in the mud carry a boot. */
  private sinking(solid: Footing): Footing {
    return (x, z) => {
      const [below, sinks] = [solid(x, z), this.sinksAt(x, z)]
      return below === null || sinks === 0 || below - this.terrain.ground.heightAt(x, z) > ON_THINGS ? below : below - sinks
    }
  }

  private isOnIce({ x, y, z }: Vec3): boolean {
    const top = this.carrying(x, z, true)
    return top !== null && y >= top
  }

  private get yaw(): number { return Math.atan2(-this.view.direction.x, -this.view.direction.z) }

  /** A boot comes down on ice that carries the walker. Where it gives way the leg goes through, and water comes out. */
  private treadOnIce(x: number, z: number, weight: number): void {
    const { ice, water } = this.terrain
    if (ice.coverAt(x, z) <= CARRIES.still) return
    this.breakIce(x, z, TREAD, weight, true, 'weight')
    if (ice.coverAt(x, z) > CARRIES.still) return
    water.disturb(x, z, TREAD * 0.5, 0.012)
    this.emit({ type: 'splash', itemId: null, position: vec3(x, water.surfaceAt(x, z) ?? this.player.feet.y, z), ...PLUNGE })
  }

  /** A foot comes down. */
  private tread({ at, yaw }: FootPose, side: Side, env: EnvironmentState, weight: number): void {
    const { physics, ground, water } = this.terrain
    const { feet } = this.player
    const { x, z } = add(at, scale(aheadOf(yaw), SOLE))
    if (this.player.standsOnIce) return this.treadOnIce(x, z, weight)
    // Trunks, stones and branches give way to no boot, and keep it off the ice.
    const below = physics.castRay(vec3(x, feet.y + LEVEL, z), DOWN, 2 * LEVEL, FILTER.boots)
    if (below && STAINED.has(below.owner.type)) return this.stain({ x, z, yaw, side, on: below.point.y })
    if (below?.owner.type === 'mud') return void this.soles(side, { mud: this.clinging(env.wetness), wipes: 'soft' })
    if (below?.owner.type !== 'ground' || Math.abs(ground.heightAt(x, z) - feet.y) > LEVEL) return
    const depth = water.depthAt(x, z)
    if (depth > FLOODED) {
      // Legs that stand in the water up to the knees push the ice apart. A boot that comes down on it from shallow water or from the bank steps on it, and it may hold.
      const wading = (water.surfaceAt(feet.x, feet.z) ?? feet.y) - feet.y > ONTO_ICE
      this.breakIce(x, z, TREAD, wading ? THROUGH : weight, true, 'weight')
      return
    }
    const { sand, soil } = terrainMasks(x, z)
    const bare = this.isTurned(x, z) ? 1 : Math.max(sand, soil)
    const rise = (dx: number, dz: number): number => (ground.heightAt(x + dx, z + dz) - ground.heightAt(x - dx, z - dz)) / (2 * SLOPE)
    const snowCover = isSheltered(vec3(x, feet.y, z)) ? 0 : env.snowCover
    const mire = this.sinksAt(x, z) / SINKS
    const wetness = Math.max(env.wetness, mire)
    const mud = this.soles(side, { mud: Math.max(mire, this.stickyAt(x, z, wetness, snowCover)), wipes: snowCover > SNOWY ? 'snow' : 'soft' })
    this.mark({ x, z, yaw, side, on: null }, imprint({ bare, steepness: Math.hypot(rise(SLOPE, 0), rise(0, SLOPE)), depth, snowCover, wetness, mud }))
  }

  /** A boot comes down on wood or stone. Where water runs over it no mud stays. */
  private stain(footfall: Footfall): void {
    const mud = this.soles(footfall.side, { mud: 0, wipes: 'hard' })
    if (this.waterOver(footfall.x, footfall.z, footfall.on) === 0) this.mark(footfall, stain(mud))
  }

  private mark(footfall: Footfall, print: Imprint | null): void {
    if (!print) return
    this.terrain.marks.add(footfall, print)
    this.did({ type: 'mark', footfall, print })
  }

  /** How much mud a boot takes up from soil that somebody turned over or threw, 0..1. */
  private clinging(wetness: number): number { return STICKY.turned * smoothstep(...STICKY.wet, Math.max(STICKY.below, wetness)) }

  /** How much mud a boot takes up from bare earth there, 0..1. Frozen earth is hard, but what a shovel turned over is soft in frost too and lies on top of the snow. */
  private stickyAt(x: number, z: number, wetness: number, snowCover: number): number {
    if (this.isTurned(x, z)) return this.clinging(wetness)
    return this.terrain.ice.isFrozen ? 0 : terrainMasks(x, z).soil * STICKY.earth * (1 - snowCover) * smoothstep(...STICKY.wet, wetness)
  }

  /**
   * Whatever comes down on the stream meets its ice, and breaks it if it is hard enough for the ice that is there.
   * Returns whether there was any. `own` is false for what another player broke. A weight on ice that holds
   * is only heard as a step; a blow knocks on it even then.
   */
  breakIce(x: number, z: number, radius: number, force: number, own = true, load: IceLoad = 'blow'): boolean {
    const { ice, water } = this.terrain
    const { met, opened, harm } = ice.strike(x, z, radius, force, load)
    const heard = harm > 0 || load === 'blow'
    // A boot on ice that holds changes nothing: the others have nothing to repeat.
    if (own && met > 0 && heard) this.did({ type: 'ice', x, z, radius, force, load })
    if (met < SOLID) return false
    if (heard) {
      const strength = load === 'weight' ? met * harm * CRACKING.weight : Math.min(1, met * (Math.min(1, force) * CRACKING.blow + harm * CRACKING.harm))
      this.emit({ type: 'ice', position: vec3(x, water.surfaceAt(x, z) ?? this.player.feet.y, z), strength, opened: opened > 0 })
    }
    return true
  }

  private land(): void {
    const target = this.kickTarget()
    if (!target) return
    this.manner = { ...this.manner, goesOn: this.goesOnAfter(target) }
    if (target.type === 'thing') this.kickThing(target)
    else {
      const { x, z } = target.position
      const { ice, water } = this.terrain
      this.breakIce(x, z, KICK.radius, KICK.force)
      if (ice.coverAt(x, z) > SOLID) return
      water.disturb(x, z, KICK.radius * 0.5, 0.012)
      this.emit({ type: 'splash', itemId: null, position: target.position, ...KICK_SPLASH })
    }
  }

  /** How the boot would push what it meets there. Null for what does not move. */
  private pushAt(target: KickTarget): Push | null {
    const item = target.type === 'thing' && target.owner.type === 'item' ? this.terrain.physics.items.get(target.owner.id) : undefined
    return item?.body.isDynamic() ? pushOf(item, target.position, this.view.direction) : null
  }
  /** How much of its speed the boot keeps: all of it if there is nothing in its way. */
  private goesOnAfter(target: KickTarget | null): number { return target ? (this.pushAt(target)?.goesOn ?? 0) : 1 }

  private kickThing(target: KickTarget & { readonly type: 'thing' }): void {
    const push = this.pushAt(target)
    this.push = push && begin(push)
    this.hit({ type: 'strike', target: target.owner, position: target.position, tool: 'boot', mass: KICK.mass })
  }
}
