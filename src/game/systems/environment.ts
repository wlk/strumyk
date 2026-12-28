import { approachEnvironment, targetEnvironment, type EnvironmentState } from '../../config/environment'
import type { Settings } from '../../config/settings'
import { STEP } from '../../physics/physicsWorld'
import type { Stage, System } from './stage'

/** Season and weather in numbers, which move smoothly to what the settings ask for. */
export class Environment implements System {
  private state: EnvironmentState
  private goal: EnvironmentState

  constructor({ settings }: Stage) { this.state = this.goal = targetEnvironment(settings) }

  get now(): EnvironmentState { return this.state }
  get target(): EnvironmentState { return this.goal }

  configure(settings: Settings): void { this.goal = targetEnvironment(settings) }
  /** Jump straight to the target weather, used when a session starts. */
  settle(): void { this.state = this.goal }
  step(): void { this.state = approachEnvironment(this.state, this.goal, STEP) }
}
