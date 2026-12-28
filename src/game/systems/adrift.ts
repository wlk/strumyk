import { length, scale } from '../../core/math'
import { applyWater, type WaterContact, type WaterField } from '../../physics/buoyancy'
import { STEP } from '../../physics/physicsWorld'
import { splashStrength } from '../../sim/spatter'
import { Environment } from './environment'
import { Splashes } from './splashes'
import type { Stage, System } from './stage'
import { Treading } from './treading'

/**
 * Ice under things that fall on it, per strength of their splash. Nothing lies on the ice: whatever falls on it with some weight has to
 * make its hole, also in the thickest.
 */
const ICE_FALL = { radius: 0.18, force: 10 } as const
/** With less ice than this on the stream everything drifts freely, 0..1. */
const HOLDS = 0.01
/** Something that comes in slower than this, or was in the water already, does not splash: m/s, and the share under water. */
const PLUNGE = { speed: 0.9, before: 0.02 } as const
/** Things splash as if they were stones of the same weight, kg/m³, up to this size, metres. */
const SPLASHING = { density: 2450, largest: 0.35 } as const

/** Things in the stream: the water carries them and takes them along, and what falls in splashes. */
export class Adrift implements System {
  private wet: ReadonlyMap<number, number> = new Map()
  private carried: ReadonlySet<number> = new Set()

  constructor(private readonly stage: Stage) {}

  /** Which part of the things around the player is under water, 0..1. */
  get submerged(): ReadonlyMap<number, number> { return this.wet }
  /** Whether the water carries a thing. */
  isAfloat(id: number): boolean { return this.carried.has(id) }

  step(): void {
    const { physics, water } = this.stage
    const wet = new Map<number, number>()
    const carried = new Set<number>()
    // What another player has laid into the stream lies there as they say.
    physics.comeToLie()
    for (const contact of applyWater(physics.nearby, this.stage.get(Environment).now.ice > HOLDS ? this.frozen : water.sim, STEP)) {
      wet.set(contact.itemId, contact.submerged)
      if (contact.afloat) carried.add(contact.itemId)
      this.plunge(contact)
    }
    this.wet = wet
    this.carried = carried
  }

  private plunge({ itemId, position, speed }: WaterContact): void {
    const { physics } = this.stage
    const item = physics.items.get(itemId)
    // What another player threw splashes where they play, and they tell.
    if (!item || (this.wet.get(itemId) ?? 0) > PLUNGE.before || speed < PLUNGE.speed || physics.led.has(itemId)) return
    const splashes = this.stage.get(Splashes)
    const size = Math.min(SPLASHING.largest, Math.cbrt(item.mass / SPLASHING.density))
    const strength = splashStrength(speed, size)
    const pool = splashes.poolAt(position)
    splashes.shove(position, size, strength)
    this.stage.get(Treading).footwork.breakIce(position.x, position.z, ICE_FALL.radius + size, strength * ICE_FALL.force)
    // The water has begun to brake it: the direction is the one it has now, the speed the one it came with.
    const velocity = item.body.linvel()
    splashes.splash({ itemId, position, velocity: scale(velocity, speed / Math.max(1e-6, length(velocity))), size, strength }, { pool })
  }

  /** Ice holds on to whatever floats: the current only moves things where the stream is open or the ice is broken. */
  private readonly frozen: WaterField = {
    surfaceAt: (x, z) => this.stage.water.sim.surfaceAt(x, z),
    velocityAt: (x, z) => {
      const v = this.stage.water.sim.velocityAt(x, z)
      const open = 1 - this.stage.get(Treading).ice.coverAt(x, z)
      return { x: v.x * open, z: v.z * open }
    },
  }
}
