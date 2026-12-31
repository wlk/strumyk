import { normalize, vec3, type Vec3 } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import { BACKPACK, weightOf } from '../../player/backpack'
import type { Hands } from '../../player/hands'
import { ledBy } from '../../player/ledFeet'
import { FREE, Legs, type Resistance } from '../../player/legs'
import { Player, SPEED, type MoveIntent } from '../../player/player'
import { firmnessAt } from '../../world/bedding'
import { softBed } from '../../world/mires'
import { START } from '../../world/places'
import { zAt } from '../../world/stream'
import { Adrift } from './adrift'
import { Environment } from './environment'
import { Handiwork } from './handiwork'
import { Pushing } from './pushing'
import type { Moment, Stage, System } from './stage'
import { Treading } from './treading'

/** How much a full backpack slows the player down. */
const PACK_LOAD = 0.22
/** A key or a stick that is moved further than this says where to walk, 0..1. */
const OWN_WAY = 0.2
/** The feet sink in a little before they count as dry. */
const WET_FEET = 0.12
/** Soil that was dug or heaped up by more than this, and what lies under more water than this, metres. */
const GROUND = { turned: 0.01, flooded: 0.02 } as const

/** Level direction in which somebody wants to walk. */
const wayOf = ({ forward, right, yaw }: MoveIntent): Vec3 =>
  normalize(vec3(-Math.sin(yaw) * forward + Math.cos(yaw) * right, 0, -Math.cos(yaw) * forward - Math.sin(yaw) * right))

/**
 * Whoever wants to lay a thing further away than the hands get goes there first, low as they are, unless they walk by themselves. Whoever
 * jumps has changed their mind.
 */
const comingCloser = (hands: Hands, wanted: MoveIntent): MoveIntent => {
  if (hands.layPace && wanted.jump) hands.keepIt()
  const pace = hands.layPace
  if (!pace) return wanted
  const walks = Math.hypot(wanted.forward, wanted.right) > OWN_WAY
  return walks ? { ...wanted, crouch: true } : ledBy(wanted, pace, SPEED.quiet, true)
}

/** The body of the player goes as fast as water, load and a kicking leg allow, and pushes aside what lies in its way. */
export class Walking implements System {
  readonly player: Player
  private readonly legs: Legs
  /** What the legs felt in the last step. */
  private felt: Resistance = FREE
  private depth = 0

  constructor(private readonly stage: Stage) {
    const { physics, ground } = stage
    // The ice is made after the player, and nobody asks for it before the first step.
    this.player = new Player(physics, START.x, zAt(START.x, START.distance), (x, z) => ground.heightAt(x, z),
      (x, z, onIt) => stage.get(Treading).footwork.carrying(x, z, onIt))
    this.legs = new Legs(physics, { firmnessAt: this.firmnessAt, isAfloat: (id) => stage.get(Adrift).isAfloat(id) })
    stage.events.on('strike', ({ target }) => { if (target.type === 'item') this.legs.letGo(target.id) })
  }

  /** Water around the feet before the last movement, metres. */
  get waterDepth(): number { return this.depth }

  step({ intent: wanted }: Moment): void {
    const { stage, player } = this
    const pushing = stage.get(Pushing)
    const [{ gear }, { footwork }] = [stage.get(Handiwork), stage.get(Treading)]
    const intent = comingCloser(gear.hands, pushing.steered(wanted))
    this.depth = this.waterAround(player.feet)
    player.step(intent, STEP, {
      waterDepth: this.depth, soft: softBed(player.feet.x, player.feet.z), most: footwork.speedLimit(wayOf(intent)),
      isLed: pushing.isPushing || gear.hands.layPace !== null, legs: this.felt, bent: Math.max(0, -gear.hands.bendAt().y),
      // The feet of somebody who pushes go exactly as fast as the rock.
      load: pushing.isPushing ? 1 : this.felt.load * gear.hands.slowdown(wayOf(intent), SPEED[player.pace]) * (1 - PACK_LOAD * weightOf(gear.backpack) / BACKPACK.maxWeight),
    })
    this.felt = this.legs.step(player, pushing.effort?.item?.id ?? gear.hands.item?.id ?? null, STEP)
    footwork.swing()
  }

  /** How firmly the ground holds what lies there, compared with the leaves of the forest floor. */
  private readonly firmnessAt = (x: number, z: number): number => {
    const { ground, water } = this.stage
    return firmnessAt(x, z, {
      wetness: this.stage.get(Environment).now.wetness, isTurned: Math.abs(ground.changeAt(x, z)) > GROUND.turned, isFlooded: water.sim.depthAt(x, z) > GROUND.flooded,
    })
  }

  /** On a trunk above the stream the feet stay dry, and on ice that carries. */
  private waterAround({ x, y, z }: Vec3): number {
    const { sim } = this.stage.water
    if (this.player.standsOnIce) return 0
    return Math.max(0, Math.min(sim.depthAt(x, z), (sim.surfaceAt(x, z) ?? y) - y + WET_FEET))
  }
}
