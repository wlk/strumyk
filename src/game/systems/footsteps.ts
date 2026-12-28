import { dot, normalize, vec3, type Vec3 } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import type { View } from '../../player/hands'
import type { Pace } from '../../player/player'
import { Steps } from '../../player/steps'
import { DUG, looseDepth } from '../../sim/litter/looseDepth'
import { daylightAt } from '../../world/daylight'
import { groundKindAt, type GroundKind } from '../../world/underfoot'
import { Environment } from './environment'
import { Gaze } from './gaze'
import type { Stage, System } from './stage'
import { Treading } from './treading'
import { Walking } from './walking'

export type StepSurface = 'leaves' | 'water' | 'snow' | 'wood' | 'stone' | 'ice' | 'mud' | GroundKind
/** `leaves` is how deep fallen leaves lie there, metres. */
export interface StepEvent { readonly type: 'step'; readonly surface: StepSurface; readonly pace: Pace; readonly position: Vec3; readonly leaves: number }

/** Light at which snow still lies on the way inside. */
const SNOWY = 0.7
/** Water that a foot has to find to splash, metres. */
const SHALLOWEST = 0.02
/** Less snow than this does not creak, 0..1. */
const CREAKS = 0.4
/** Mud squelches where a sole sinks in so far, metres. */
const SQUELCHES = 0.02
/** Leaves that lie deeper than this are heard, whatever is under them, metres. */
const RUSTLES = 0.02
/** What a foot does to the water: metres around it, and metres up and down. */
const WADE = { around: 0.18, amount: 0.012 } as const

/** 1 for somebody who walks where they look, 0 to the side, -1 backwards. */
const forwardIn = ({ direction }: View, motion: Vec3): number =>
  dot(normalize(vec3(direction.x, 0, direction.z)), normalize(vec3(motion.x, 0, motion.z)))
/** 1 for somebody who walks to their right, 0 where they look, -1 to their left. */
const asideIn = ({ direction }: View, motion: Vec3): number =>
  dot(normalize(vec3(-direction.z, 0, direction.x)), normalize(vec3(motion.x, 0, motion.z)))

/**
 * The steps of the player and how they sound. They are counted before the feet move: the picture shows the feet after that,
 * and the marks have to lie below the same ones.
 */
export class Footsteps implements System {
  /** A foot comes down exactly when it is heard. */
  readonly steps = new Steps()

  constructor(private readonly stage: Stage) {}

  step(): void {
    const { stage, stage: { player } } = this
    const { distanceWalked: distance, speed, isGrounded: grounded } = player
    const { view } = stage.get(Gaze)
    const [forward, aside] = [forwardIn(view, player.motion), asideIn(view, player.motion)]
    if (!this.steps.update({ distance, speed, forward, aside, grounded }, stage.get(Treading).footwork.drivenStep, STEP)) return
    const { feet, pace } = player
    const surface = this.surfaceUnder(stage.get(Walking).waterDepth)
    if (surface === 'water') this.wade(feet)
    stage.events.add({ type: 'step', surface, pace, position: feet, leaves: this.leavesUnder(surface, feet) })
  }

  /** The stream feels a foot. */
  wade({ x, z }: Vec3): void { this.stage.water.sim.disturb(x, z, WADE.around, WADE.amount) }

  /** How deep fallen leaves lie under a boot, metres. */
  leavesUnder(surface: StepSurface, { x, z }: Vec3): number {
    const { ground, water } = this.stage
    return surface === 'leaves' ? looseDepth(x, z, { ground, water: water.sim }, this.stage.get(Environment).now) : 0
  }

  private surfaceUnder(waterDepth: number): StepSurface {
    const { standsOn, standsOnIce, feet } = this.stage.player
    if (standsOnIce) return 'ice'
    if (standsOn === 'wood' || standsOn === 'planks') return 'wood'
    if (waterDepth > SHALLOWEST) return 'water'
    if (this.stage.get(Environment).now.snowCover > CREAKS && daylightAt(feet) > SNOWY) return 'snow'
    if (standsOn === 'stone') return 'stone'
    if (standsOn === 'mud' || this.stage.get(Treading).footwork.sinksAt(feet.x, feet.z) > SQUELCHES) return 'mud'
    if (this.leavesUnder('leaves', feet) > RUSTLES) return 'leaves'
    // Where somebody has dug or heaped, there is bare soil.
    return Math.abs(this.stage.ground.changeAt(feet.x, feet.z)) > DUG ? 'earth' : groundKindAt(feet.x, feet.z) ?? 'leaves'
  }
}
