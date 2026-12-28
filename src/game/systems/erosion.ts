import { FAR } from '../../sim/waterSim'
import type { Current } from '../../world/ground'
import { every } from './clock'
import type { Stage, System } from './stage'

const WASH_SECONDS = 0.5

/** The stream carries away soil that was heaped up in its way. */
export class Erosion implements System {
  private readonly isDue = every(WASH_SECONDS)

  constructor(private readonly stage: Stage) {}

  step(): void { if (this.isDue()) this.stage.ground.wash(WASH_SECONDS, this.ownCurrent()) }

  /** Where several players stand at the same dam, one of them washes its soil away for all. */
  private ownCurrent(): Current {
    const { water: { current }, companions, ground: { nz, minX, cell } } = this.stage
    if (companions.all.length === 0) return current
    return { speed: current.speed, depth: (c) => (companions.keeps(minX + (Math.floor(c / nz) + 0.5) * cell, FAR.last) ? current.depth(c) : 0) }
  }
}
