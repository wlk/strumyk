import { clamp } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'

/** After a hiccup the game slows down instead of simulating many steps at once. */
const MAX_STEPS = 4
/** On phones the simulation is the slow part: catching up only delays the next picture. Slow ones get twice the pictures this way. */
const HANDHELD_STEPS = 2
/** Milliseconds. Screens of phones with 120 pictures a second get every other one: more only heats the phone up. */
const SHORTEST_FRAME = 10
/** No picture counts for more than this, seconds: the page was in the background. */
const LONGEST_FRAME = 0.25
/** Pictures over which their number per second is measured. */
const FPS_WINDOW = 60

export interface LoopHooks {
  /** Called for every picture that the screen wants, also while there is nothing to draw. `elapsed`: seconds since the last one. */
  readonly poll: (elapsed: number) => void
  /** Whether there is something to draw. Until then the time passes without steps. */
  readonly isReady: () => boolean
  /** One fixed step of everything. */
  readonly step: () => void
  /** `alpha` is the share of the time between the last two steps, `elapsed` the seconds since the last picture. */
  readonly draw: (alpha: number, elapsed: number) => void
}

/** The game loop: pictures come when the screen wants one, and the steps of the simulation between them are all equally long. */
export class Loop {
  private last = 0
  /** Seconds that have passed but are not simulated yet. */
  private lag = 0
  private readonly times: number[] = []

  constructor(private readonly handheld: boolean, private readonly hooks: LoopHooks) {}

  get framesPerSecond(): number {
    const sum = this.times.reduce((a, b) => a + b, 0)
    return sum > 0 ? this.times.length / sum : 0
  }

  run(): void {
    this.begin(performance.now())
    const next = (now: number): void => {
      requestAnimationFrame(next)
      this.frame(now)
    }
    requestAnimationFrame(next)
  }

  /** The time before `now`, in milliseconds, does not count. */
  begin(now: number): void { this.last = now }

  /** The screen wants a picture. */
  frame(now: number): void {
    if (this.handheld && now - this.last < SHORTEST_FRAME) return
    // The first picture may have begun a little before the loop did.
    const elapsed = clamp((now - this.last) / 1000, 0, LONGEST_FRAME)
    this.last = now
    this.hooks.poll(elapsed)
    if (!this.hooks.isReady()) return
    this.times.push(elapsed)
    if (this.times.length > FPS_WINDOW) this.times.shift()
    this.lag = Math.min(this.lag + elapsed, STEP * (this.handheld ? HANDHELD_STEPS : MAX_STEPS))
    while (this.lag >= STEP) {
      this.lag -= STEP
      this.hooks.step()
    }
    this.hooks.draw(this.lag / STEP, elapsed)
  }
}
