import { dot, lerp, smoothstep, sub, vec3, type Vec3 } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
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
/**
 * A boot that is kicked through water takes some along and throws it up where it comes out, or where something stops it. `share`: how fast
 * the water goes in, compared with the boot, up to `speed`, m/s, and `down` for each of them. Slower than `slowest`, m/s, the boot only makes
 * waves, and deeper than `deepest`, metres, as well. It is stopped when it has lost so much of its speed. Whatever happens before the boot is so far
 * `ahead` of the body, metres, is still the swing.
 */
const KICKING = { size: 0.09, share: 0.42, speed: 3.2, down: 0.19, slowest: 2.5, deepest: 0.45, stopped: 0.5, ahead: 0.2 } as const
/** A sole that is no higher than this above the water touches it, metres: it is wavy there, and the boot has a welt. */
const TOUCHES = 0.015
/** Less water than this only wets a sole, metres. */
const SHALLOWEST = 0.02
/** Under more ice than this there is no way for the water to get out. */
const CLOSED = 0.5

/** Boots in the water: a jump, a run and a kick send it flying. Whoever walks only makes rings. */
export class Paddling implements System {
  /** How fast the player came down one step ago, m/s. Nothing on the ground, and in water that they have fallen into already. */
  private falling = 0
  /** The boot of a kick one step ago: where its tip was, how fast it went ahead, and whether that was in the water. `isDone`: it has splashed. */
  private boot: { readonly tip: Vec3; readonly speed: number; readonly isIn: boolean; readonly isDone: boolean } | null = null

  constructor(private readonly stage: Stage) {
    stage.events.on('step', ({ surface, pace }, own) => { if (own && surface === 'water' && pace === 'run') this.run() })
  }

  step(): void {
    this.kick()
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

  /** Follows the boot of a kick. The water flies when the boot is there, and not when the leg begins to swing. */
  private kick(): void {
    const [tip, before] = [this.stage.get(Treading).footwork.kickedTip, this.boot]
    if (!tip) { this.boot = null; return }
    const { direction } = this.stage.get(Gaze).view
    const ahead = aheadOf(Math.atan2(-direction.x, -direction.z))
    const speed = before ? dot(sub(tip, before.tip), ahead) / STEP : 0
    const { surface, depth } = this.stage.get(Splashes).poolAt(tip)
    const isIn = surface !== null && tip.y < surface + TOUCHES && depth > SHALLOWEST && depth < KICKING.deepest
    // Out of the water, on top of it or beyond its edge. Or still in it, but something stopped it there.
    const isOver = before !== null && !before.isDone && before.isIn && before.speed > KICKING.slowest && dot(sub(before.tip, this.stage.player.feet), ahead) > KICKING.ahead
      && (!isIn || speed < before.speed * KICKING.stopped)
    if (isOver) {
      const pace = Math.min(KICKING.speed, before.speed * KICKING.share)
      this.splash(before.tip, KICKING.size, vec3(ahead.x * pace, -pace * KICKING.down, ahead.z * pace))
    }
    this.boot = { tip, speed, isIn, isDone: isOver || (before?.isDone ?? false) }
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
