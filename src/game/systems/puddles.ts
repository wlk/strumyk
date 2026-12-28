import { STEP } from '../../physics/physicsWorld'
import { WetMarks } from '../../sim/wetMarks'
import { Environment } from './environment'
import type { Stage, System } from './stage'

/** Water that splashed onto dry ground, until it has dried. */
export class Puddles implements System {
  readonly marks = new WetMarks()

  constructor(private readonly stage: Stage) {}

  step(): void { this.marks.update(this.stage.get(Environment).now, STEP) }
}
