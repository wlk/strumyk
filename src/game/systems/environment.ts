import { approachEnvironment, targetEnvironment, type EnvironmentState } from '../../config/environment'
import type { Settings } from '../../config/settings'
import { STEP } from '../../physics/physicsWorld'
import type { Stage, System } from './stage'

/** What somebody else makes of season and weather: how it is now, and how it will be in a moment. */
export interface Guidance { readonly now: EnvironmentState; readonly soon: EnvironmentState }

/** Season and weather in numbers, which move smoothly to what the settings ask for. */
export class Environment implements System {
  private state: EnvironmentState
  private goal: EnvironmentState
  private guided: Guidance | null = null

  constructor({ settings }: Stage) { this.state = this.goal = targetEnvironment(settings) }

  get now(): EnvironmentState { return this.state }
  get target(): EnvironmentState { return this.guided?.soon ?? this.goal }
  /** Not the settings decide at the moment. What changes slowly by itself, like the snow on trees, should keep up. */
  get isGuided(): boolean { return this.guided !== null }

  configure(settings: Settings): void { this.goal = targetEnvironment(settings) }
  /** Jump straight to the target weather, used when a session starts. */
  settle(): void { this.state = this.guided?.now ?? this.goal }

  /** Season and weather are these, from moment to moment, whatever the settings say. With null the settings count again, at once. */
  guide(guidance: Guidance | null): void {
    this.guided = guidance
    this.settle()
  }

  step(): void { if (!this.guided) this.state = approachEnvironment(this.state, this.goal, STEP) }
}
