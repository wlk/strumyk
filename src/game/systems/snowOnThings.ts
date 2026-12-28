import { STEP } from '../../physics/physicsWorld'
import { SnowCaps } from '../../sim/snowCaps'
import { Adrift } from './adrift'
import { Building } from './building'
import { Environment } from './environment'
import type { Stage, System } from './stage'

/** Snow stays on things that lie still, and goes along with them when they are picked up. */
export class SnowOnThings implements System {
  readonly caps = new SnowCaps()

  constructor(private readonly stage: Stage) {}

  step(): void { this.caps.update(this.stage.physics.nearby, this.stage.get(Adrift).submerged, this.stage.get(Environment).now, STEP, this.stage.get(Building).keepsDry) }
}
