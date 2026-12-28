import RAPIER from '@dimforge/rapier3d-compat'
import { quatFromYaw, quatMultiply, vec3 } from '../../core/math'
import type { ItemSpec } from '../../physics/physicsWorld'
import { SHOVEL_ID } from '../../world/landmarks'
import type { Layout } from '../../world/layout'
import { every } from './clock'
import { Discoveries } from './discoveries'
import { LostThings, RECYCLE_SECONDS } from './lostThings'
import type { Stage, System } from './stage'

/** The shovel comes after all other things. */
export const shovelIn = ({ items }: Layout): number => items.length
/** Stuck upright in the soil, a little aslant, and how high its middle is above the ground, metres. */
const UPRIGHT = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 } as const
const LEAN = { x: Math.sin(0.09), y: 0, z: 0, w: Math.cos(0.09) } as const
const STICKS_OUT = 0.49

/** The only shovel: where it was hidden, and that it is never lost for good. */
export class ShovelPlace implements System {
  readonly id: number
  private hiding = 0
  private readonly isDue = every(RECYCLE_SECONDS)

  constructor(private readonly stage: Stage) {
    this.id = shovelIn(stage.layout)
    const lying = this.lyingSince
    if (lying) stage.physics.addLying(this.spec, lying)
  }

  /** The number of the hiding place. */
  get spot(): number { return this.hiding }

  private get spec(): ItemSpec { return { id: this.id, kind: 'shovel', variant: 0, scale: 1 } }
  /** Where an earlier walk left it, unless it was carried. */
  private get lyingSince() { return this.stage.saved?.things.find(({ id }) => id === this.id) }

  /** `spot` picks the hiding place. A saved walk goes on with its own, or with the shovel where it was left. */
  begin(spot: number): void {
    const { saved, layout: { shovelSpots } } = this.stage
    this.hiding = Math.abs(Math.floor(saved?.shovelSpot ?? spot)) % shovelSpots.length
    if (!this.lyingSince) this.hide(this.hiding)
  }

  step(): void { if (this.isDue()) this.bringBack() }

  /** As if somebody had just stopped working. */
  private hide(n: number): void {
    const { layout, physics, ground } = this.stage
    this.hiding = n
    const spot = layout.shovelSpots[n]!
    const { body } = physics.items.get(this.id) ?? physics.addItem(this.spec, vec3(0, 0, 0), UPRIGHT)
    body.setBodyType(RAPIER.RigidBodyType.Fixed, false)
    body.setTranslation(vec3(spot.x, ground.heightAt(spot.x, spot.z) + STICKS_OUT, spot.z), false)
    body.setRotation(quatMultiply(quatFromYaw(spot.yaw), quatMultiply(LEAN, UPRIGHT)), false)
  }

  private bringBack(): void {
    const { items, led } = this.stage.physics
    const body = items.get(this.id)?.body
    if (!body?.isEnabled() || !body.isDynamic() || led.has(this.id) || !this.stage.get(LostThings).isLost(body.translation())) return
    this.hide(0)
    // The map must not show the hiding place.
    this.stage.get(Discoveries).forget(SHOVEL_ID)
  }
}
