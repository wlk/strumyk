import { NO_WAY, pullOf, type Way } from './pad'

/** All in radii of the pad and seconds. */
const BALL = {
  /** A finger that rests trembles by this much. */
  jitter: 0.006,
  /** Over this long the speed of the finger is measured. */
  measured: 0.04,
  /** After a flick the ball loses its speed at this rate, 1/s, and stops below this speed. */
  friction: 4.5, slowest: 0.12,
} as const

/** A touch pad that feels like a ball below the finger: it follows, and after a flick it rolls on for a while. */
export class Trackball {
  /** Where the finger holds the ball, or null without a finger. */
  private held: Way | null = null
  private rolled = NO_WAY
  private speed = NO_WAY

  /** The finger is here now, -1..1. */
  touch(x: number, y: number): void {
    if (!this.held) {
      this.held = { x, y }
      this.rolled = this.speed = NO_WAY
      return
    }
    const way = { x: x - this.held.x, y: y - this.held.y }
    const length = pullOf(way)
    if (length <= BALL.jitter) return
    // The ball lags behind by the trembling: so it neither jumps nor stops when a slow finger crosses the border.
    const share = 1 - BALL.jitter / length
    this.held = { x: this.held.x + way.x * share, y: this.held.y + way.y * share }
    this.rolled = { x: this.rolled.x + way.x * share, y: this.rolled.y + way.y * share }
  }

  lift(): void { this.held = null }

  /** How far the ball has rolled since the last time, `seconds` ago. */
  take(seconds: number): Way {
    const { rolled } = this
    this.rolled = NO_WAY
    if (seconds <= 0) return rolled
    if (this.held) {
      const share = 1 - Math.exp(-seconds / BALL.measured)
      this.speed = { x: this.speed.x + (rolled.x / seconds - this.speed.x) * share, y: this.speed.y + (rolled.y / seconds - this.speed.y) * share }
      return rolled
    }
    if (this.speed === NO_WAY) return rolled
    const way = { x: rolled.x + this.speed.x * seconds, y: rolled.y + this.speed.y * seconds }
    const left = Math.exp(-BALL.friction * seconds)
    const slower = { x: this.speed.x * left, y: this.speed.y * left }
    this.speed = pullOf(slower) < BALL.slowest ? NO_WAY : slower
    return way
  }
}
