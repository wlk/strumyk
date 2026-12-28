import { approachEnvironment, targetEnvironment, type EnvironmentState } from '../../config/environment'
import { isSameWeather, type Settings } from '../../config/settings'
import { STEP } from '../../physics/physicsWorld'
import type { Stage, System } from './stage'

/**
 * Weather that comes by itself takes about a minute. Chosen in the settings it is there within seconds, because the player waits
 * for it: so much faster.
 */
const SLOWLY = 1 / 25

/** Season and weather in numbers, which move smoothly to what the settings ask for. */
export class Environment implements System {
  private state: EnvironmentState
  private goal: EnvironmentState
  /** The settings that this goal follows from, and how fast it is reached. */
  private asked: Settings
  private pace = 1

  constructor({ settings }: Stage) {
    this.asked = settings
    this.state = this.goal = targetEnvironment(settings)
  }

  get now(): EnvironmentState { return this.state }
  get target(): EnvironmentState { return this.goal }

  /** Also called when only the volume has changed: a shower that is just coming up must not be there at once. */
  configure(settings: Settings): void { if (!isSameWeather(settings, this.asked)) this.turnTo(settings, 1) }
  /** The weather changes by itself. */
  drift(settings: Settings): void { this.turnTo(settings, SLOWLY) }

  private turnTo(settings: Settings, pace: number): void {
    this.asked = settings
    this.goal = targetEnvironment(settings)
    this.pace = pace
  }

  /** Jump straight to the target weather, used when a session starts. */
  settle(): void { this.state = this.goal }
  step(): void { this.state = approachEnvironment(this.state, this.goal, STEP * this.pace) }
}
