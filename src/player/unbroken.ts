import { add, distance, length, scale, sub, vec3, type Vec3 } from '../core/math'

const NOTHING = vec3(0, 0, 0)
/** How fast a body gives up a movement that was broken off, per second: from deep down it is upright again after a good half second. */
const FADING = 10.5
/** Whoever moves on purpose changes speed by less than this from one step to the next, and is never faster than this, m/s. */
const ON_PURPOSE = { change: 0.9, speed: 6 } as const

/**
 * A movement that never jumps, although its goal does when something is broken off or ends too early. The body goes on from where
 * it is with the speed that it has, and what separates it from the new goal fades away.
 */
export class Unbroken {
  private goal: Vec3 = NOTHING
  /** Speed of the goal, m/s. Null when it has just jumped: only the next step can tell. */
  private speed: Vec3 | null = NOTHING
  /** From the goal to the movement: metres, how fast that changes, and how fast the speed of it does. */
  private off: Vec3 = NOTHING
  private drift: Vec3 = NOTHING
  private push: Vec3 = NOTHING

  /**
   * Time passes. It comes back like a door with a good closer, never beyond the end, and the force for it grows from nothing, as in
   * muscles: x''' + 3 r x'' + 3 r² x' + r³ x = 0 with r = `FADING`, which has an exact solution.
   */
  fade(dt: number): void {
    const { off, drift, push } = this
    const first = add(drift, scale(off, FADING))
    const second = scale(add(push, add(scale(drift, 2 * FADING), scale(off, FADING * FADING))), 0.5)
    const kept = Math.exp(-FADING * dt)
    const slope = scale(add(first, scale(second, 2 * dt)), kept)
    this.off = scale(add(off, add(scale(first, dt), scale(second, dt * dt))), kept)
    this.drift = sub(slope, scale(this.off, FADING))
    this.push = add(sub(scale(second, 2 * kept), scale(slope, 2 * FADING)), scale(this.off, FADING * FADING))
  }

  /** Where the movement is `dt` seconds later. Call `fade` before. */
  follow(goal: Vec3, dt: number): Vec3 {
    const { speed: before } = this
    const speed = scale(sub(goal, this.goal), 1 / dt)
    this.goal = goal
    if (before && distance(speed, before) < ON_PURPOSE.change) this.speed = speed
    else {
      const known = before ?? NOTHING
      this.off = add(this.off, scale(sub(known, speed), dt))
      // The new goal may be on its way already.
      const isMoving = !before && length(speed) < ON_PURPOSE.speed
      this.drift = add(this.drift, sub(known, isMoving ? speed : NOTHING))
      this.speed = isMoving ? speed : null
    }
    return add(goal, this.off)
  }
}
