import type { Settings } from '../../config/settings'
import { Clock } from './clock'
import type { Stage, System } from './stage'

/** The others in the room move on, and know what this player is called. */
export class Company implements System {
  constructor(private readonly stage: Stage) { this.configure(stage.settings) }

  configure({ name }: Settings): void { this.stage.companions.ownName = name }
  step(): void { this.stage.companions.step(this.stage.get(Clock).time) }
}
