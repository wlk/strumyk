import { lerp, smoothstep, vec3, type Vec3 } from '../../core/math'
import { aheadOf } from '../../player/head'
import { splashStrength } from '../../sim/spatter'
import { Gaze } from './gaze'
import { Splashes } from './splashes'
import type { Stage, System } from './stage'
import { Treading } from './treading'

/**
 * Whoever comes down in water faster than the first number, m/s, splashes. Somebody who steps off a bank does it with one boot, and
 * from the second number on, which is that of a jump, with both: that is as big as these sizes, metres.
 */
const LANDING = { speeds: [1.7, 3.5], sizes: [0.08, 0.17] } as const
/** A boot that runs through water: how big it is, metres, the share of the speed of the runner with which it goes in, and how fast it comes down, m/s. */
const RUNNING = { size: 0.07, share: 0.45, down: 1.5 } as const
/** A boot that is kicked through water: how far ahead of the body it goes in, metres, and how fast, m/s. In deeper water than this, metres, it is stopped. */
const KICKING = { ahead: 0.45, size: 0.09, speed: 3.2, down: 0.6, deepest: 0.45 } as const
/** Somebody whose feet are further above the water than this kicks the air, metres: on a footbridge, a trunk or a steep bank. */
const ABOVE = 0.08
/** Less water than this only wets a sole, metres. */
const SHALLOWEST = 0.02
/** Under more ice than this there is no way for the water to get out. */
const CLOSED = 0.5

/** Boots in the water: a jump, a run and a kick send it flying. Whoever walks only makes rings. */
export class Paddling implements System {
  /** How fast the player came down one step ago, m/s. Nothing on the ground, and in water that they have fallen into already. */
  private falling = 0

  constructor(private readonly stage: Stage) {
    stage.events.on('step', ({ surface, pace }, own) => { if (own && surface === 'water' && pace === 'run') this.run() })
    stage.events.on('swing', ({ by }) => { if (by === 'boot') this.kick() })
  }

  step(): void {
    const { feet, motion, isGrounded } = this.stage.player
    const speed = this.falling
    const { surface } = this.stage.get(Splashes).poolAt(feet)
    const isIn = surface !== null && feet.y <= surface
    this.falling = isGrounded || isIn ? 0 : Math.max(0, -motion.y)
    if (isIn && speed > LANDING.speeds[0]) this.splash(feet, lerp(...LANDING.sizes, smoothstep(...LANDING.speeds, speed)), vec3(motion.x, -speed, motion.z))
  }

  private run(): void {
    const { feet, motion } = this.stage.player
    this.splash(feet, RUNNING.size, vec3(motion.x * RUNNING.share, -RUNNING.down, motion.z * RUNNING.share))
  }

  private kick(): void {
    const { direction } = this.stage.get(Gaze).view
    const ahead = aheadOf(Math.atan2(-direction.x, -direction.z))
    const { feet } = this.stage.player
    const at = vec3(feet.x + ahead.x * KICKING.ahead, feet.y, feet.z + ahead.z * KICKING.ahead)
    const { surface, depth } = this.stage.get(Splashes).poolAt(at)
    if (surface === null || depth > KICKING.deepest || feet.y > surface + ABOVE) return
    this.splash(at, KICKING.size, vec3(ahead.x * KICKING.speed, -KICKING.down, ahead.z * KICKING.speed))
  }

  private splash(at: Vec3, size: number, velocity: Vec3): void {
    const splashes = this.stage.get(Splashes)
    const pool = splashes.poolAt(at)
    if (pool.surface === null || pool.depth < SHALLOWEST || this.stage.get(Treading).ice.coverAt(at.x, at.z) > CLOSED) return
    const position = vec3(at.x, pool.surface, at.z)
    const strength = splashStrength(Math.hypot(velocity.x, velocity.y, velocity.z), size)
    splashes.shove(position, size, strength)
    splashes.splash({ itemId: null, position, velocity, size, strength }, { pool })
  }
}
