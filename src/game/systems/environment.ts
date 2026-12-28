import { approachEnvironment, targetEnvironment, type EnvironmentState } from '../../config/environment'
import { isSameSky, isSameWeather, type Settings } from '../../config/settings'
import { STEP } from '../../physics/physicsWorld'
import type { Stage, System } from './stage'

/**
 * Weather that comes by itself takes about a minute. Chosen in the settings it is there within seconds, because the player waits
 * for it: so much faster.
 */
const SLOWLY = 1 / 25
/** What the player changes with the sliders of wind and stream. */
const answersOf = ({ wind, inflow }: EnvironmentState): Pick<EnvironmentState, 'wind' | 'inflow'> => ({ wind, inflow })

/** Season and weather in numbers, which move smoothly to what the settings ask for. */
export class Environment implements System {
  private state: EnvironmentState
  private goal: EnvironmentState
  /** The settings that this goal follows from, and how fast it is reached. */
  private asked: Settings
  private pace = 1
  /** Wind and stream were changed since then: they answer at once, also while a shower is only coming up. */
  private answers = false

  constructor({ settings }: Stage) {
    this.asked = settings
    this.state = this.goal = targetEnvironment(settings)
  }

  get now(): EnvironmentState { return this.state }
  get target(): EnvironmentState { return this.goal }
  /** The weather comes by itself, or has come like that, and nobody waits for it. */
  get isDrifting(): boolean { return this.pace < 1 }

  /** Also called when only the volume has changed: a shower that is just coming up must not be there at once. */
  configure(settings: Settings): void {
    if (isSameWeather(settings, this.asked)) return
    if (isSameSky(settings, this.asked)) this.turnTo(settings, this.pace, true)
    else this.turnTo(settings, 1)
  }
  /** The weather changes by itself. */
  drift(settings: Settings): void { this.turnTo(settings, SLOWLY) }
  /** The player waits for the weather that was only coming up. */
  hurry(): void { this.pace = 1 }

  private turnTo(settings: Settings, pace: number, answers = false): void {
    this.asked = settings
    this.goal = targetEnvironment(settings)
    this.pace = pace
    this.answers = answers
  }

  /** Jump straight to the target weather, used when a session starts. */
  settle(): void {
    this.state = this.goal
    this.pace = 1
  }
  step(): void { this.passes(STEP) }

  /** So many seconds pass at once. That is the same as step by step. */
  passes(seconds: number): void {
    const { state, goal, pace, answers } = this
    const next = approachEnvironment(state, goal, seconds * pace)
    this.state = answers ? { ...next, ...approachEnvironment(answersOf(state), answersOf(goal), seconds) } : next
  }
}
