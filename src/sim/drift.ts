import type { Random } from '../core/random'
import type { WaterField } from '../physics/buoyancy'
import { kindOf } from './leafKinds'

export interface LeafPose { x: number; y: number; z: number; yaw: number; readonly size: number; readonly variant: number; readonly spin: number; vx: number; vz: number; stranded: number }

const FOLLOW = 6
const STRANDED_SECONDS = 6
/** Leaves wander sideways a little, so they do not all follow the same line. */
const WANDER = 0.035
/** Each leaf turns its own way, at most by this much for each metre that it drifts, radians. */
const SPIN = 0.87

const createLeaf = (at: { readonly x: number; readonly z: number }, random: Random): LeafPose => {
  const [yaw, size, roll] = [random() * 6.28, 0.05 + random() * 0.045, random()]
  // The later digits of the number that chose the kind: leaves of one kind must not all turn the same way.
  const spin = (((roll * 97) % 1) * 2 - 1) * SPIN
  return { ...at, y: -10, yaw, size, variant: kindOf(roll), spin, vx: 0, vz: 0, stranded: 0 }
}

/** Leaves floating on the stream: they make the current visible and pile up behind dams. */
export class DriftingLeaves {
  /** Updated in place every step: this is a particle buffer, not shared state. */
  readonly poses: readonly LeafPose[]

  constructor(count: number, private readonly spawn: (random: Random) => { readonly x: number; readonly z: number }, private readonly random: Random) {
    this.poses = Array.from({ length: count }, () => createLeaf(spawn(random), random))
  }

  /** Leaves outside of `reach` around the player start again closer by. */
  update(dt: number, water: WaterField, centre = 0, reach = Infinity): void {
    const ease = Math.min(1, FOLLOW * dt)
    for (const leaf of this.poses) {
      if (Math.abs(leaf.x - centre) > reach) this.restart(leaf)
      const surface = water.surfaceAt(leaf.x, leaf.z)
      if (surface === null) {
        leaf.stranded += dt
        if (leaf.stranded > STRANDED_SECONDS || leaf.y < -5) this.restart(leaf)
        continue
      }
      leaf.stranded = 0
      const flow = water.velocityAt(leaf.x, leaf.z)
      leaf.vx += (flow.x - leaf.vx) * ease
      leaf.vz += (flow.z - leaf.vz) * ease
      const speed = Math.hypot(leaf.vx, leaf.vz)
      const x = leaf.x + leaf.vx * dt + (this.random() - 0.5) * WANDER * speed * dt
      const z = leaf.z + leaf.vz * dt + (this.random() - 0.5) * WANDER * speed * 8 * dt
      // Slide along the shore instead of leaving the water.
      if (water.surfaceAt(x, leaf.z) !== null) leaf.x = x
      if (water.surfaceAt(leaf.x, z) !== null) leaf.z = z
      leaf.y = surface
      leaf.yaw += leaf.spin * speed * dt
    }
  }

  private restart(leaf: LeafPose): void {
    const { x, z } = this.spawn(this.random)
    leaf.x = x
    leaf.z = z
    leaf.y = -10
    leaf.vx = leaf.vz = leaf.stranded = 0
  }
}
