import { STEP } from '../../physics/physicsWorld'
import { Silt } from '../../sim/silt'
import { Environment } from './environment'
import type { Stage, System } from './stage'
import { Watching } from './watching'

/** The water flows on around everything that lies in it, and takes the mud along. */
export class Stream implements System {
  /** What makes the water muddy where something went in. */
  readonly silt: Silt

  constructor(private readonly stage: Stage) { this.silt = new Silt(stage.water.sim) }

  step(): void {
    const { water, physics } = this.stage
    water.focusOn(this.stage.get(Watching).x)
    water.update(physics.nearby, STEP, this.stage.get(Environment).now.inflow)
    this.silt.update(STEP)
  }
}
