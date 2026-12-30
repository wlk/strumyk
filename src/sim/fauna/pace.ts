import { lerp } from '../../core/math'

type Place = { readonly x: number; readonly z: number }
/** Metres per second. */
export interface Speed { readonly speedX: number; readonly speedZ: number }

/** Nobody is as fast as this: it was a jump to another place, and no movement, m/s. */
const JUMP = 12
/** How quickly the pace that others see follows the real one, per second. */
const FOLLOWS = 1.5
const STILL: Speed = { speedX: 0, speedZ: 0 }

/** How fast somebody moves, as others see it: evened out over a moment. */
export class Pace {
  private before: Place | null = null
  private speed = STILL

  follow({ x, z }: Place, dt: number): Speed {
    const { before, speed } = this
    this.before = { x, z }
    const [speedX, speedZ] = before ? [(x - before.x) / dt, (z - before.z) / dt] : [0, 0]
    const share = Math.min(1, dt * FOLLOWS)
    this.speed = share === 1 || Math.hypot(speedX, speedZ) > JUMP ? STILL : { speedX: lerp(speed.speedX, speedX, share), speedZ: lerp(speed.speedZ, speedZ, share) }
    return this.speed
  }
}
