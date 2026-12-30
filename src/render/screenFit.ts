import { clamp } from '../core/math'
import type { QualityPreset } from './quality'

/** Degrees. `up` is the angle on wide screens; on upright ones it grows up to `most` to show at least `across`. */
const VIEW = { up: 68, across: 50, most: 84 } as const
const RADIANS = Math.PI / 180

/** Vertical field of view in degrees for a screen of this width / height. */
export const fieldOfView = (aspect: number): number => {
  const needed = (2 * Math.atan(Math.tan((VIEW.across / 2) * RADIANS) / aspect)) / RADIANS
  return clamp(needed, VIEW.up, VIEW.most)
}

export interface Screen {
  /** CSS pixels. */
  readonly width: number
  readonly height: number
  /** Real pixels per CSS pixel. */
  readonly density: number
}

/** Drawn pixels per CSS pixel. */
export const pixelRatio = (preset: Pick<QualityPreset, 'pixelRatio' | 'leastPixels'>, { width, height, density }: Screen): number =>
  Math.min(density, Math.max(preset.pixelRatio, Math.sqrt(preset.leastPixels / Math.max(1, width * height))))

const WINDOW_SECONDS = 2
/** Slower than 28 pictures a second is too slow. Phones that save power stop at 30: that must not count. */
const TOO_SLOW = 1 / 28
const STEP_DOWN = 0.8
const LEAST = 0.55
/** Frame time after a step, as a share of the time before, from which the step was in vain. */
const NO_HELP = 0.95

/** Draws fewer pixels on phones that cannot keep up. Only goes down: going back up again would make the picture pump. */
export class Sharpness {
  /** Factor for the pixel ratio. */
  private current = 1
  private seconds = 0
  private frames = 0
  private longest = 0
  /** The first pictures compile shaders and say nothing about the speed. */
  private warm = false
  private before: { readonly scale: number; readonly mean: number } | null = null
  private settled = false

  get scale(): number { return this.current }

  /** Count one picture. Returns whether the scale has changed. */
  tick(dt: number): boolean {
    if (this.settled) return false
    this.seconds += dt
    this.frames++
    this.longest = Math.max(this.longest, dt)
    if (this.seconds < WINDOW_SECONDS) return false
    // One hiccup, for example after coming back from another app, says nothing about the speed.
    const mean = (this.seconds - this.longest) / Math.max(1, this.frames - 1)
    this.seconds = this.frames = this.longest = 0
    if (!this.warm) {
      this.warm = true
      return false
    }
    return this.judge(mean)
  }

  private judge(mean: number): boolean {
    const { before, current } = this
    this.before = null
    if (before && mean > before.mean * NO_HELP) {
      // The processor is the limit, not the number of pixels: give them back.
      this.current = before.scale
      this.settled = true
      return true
    }
    if (mean <= TOO_SLOW || current <= LEAST) return false
    this.before = { scale: current, mean }
    this.current = Math.max(LEAST, current * STEP_DOWN)
    return true
  }
}
