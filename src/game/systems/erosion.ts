import { Sediment, type Load } from '../../sim/sediment'
import { FAR } from '../../sim/waterSim'
import type { Current, GroundEdits } from '../../world/ground'
import { every } from './clock'
import type { Stage, System } from './stage'
import { Stream } from './stream'

const WASH_SECONDS = 0.5

/** The stream carries away soil that was heaped up in its way, and lets it sink where it slows down. */
export class Erosion implements System {
  /** Soil on its way with the water. It is not saved: within a minute it has settled or is gone. */
  readonly sediment: Sediment
  private readonly isDue = every(WASH_SECONDS)

  constructor(private readonly stage: Stage) { this.sediment = new Sediment(stage.ground, stage.water, stage.get(Stream).silt) }

  step(): void { if (this.isDue()) this.sediment.step(WASH_SECONDS, this.ownCurrent()) }

  /** The ground is about to change as another player tells. */
  heard(edits: GroundEdits): void { this.takenElsewhere(this.sediment.takenBy(edits)) }
  /** What the stream took from something that another player looks after. It does that only so often, so one message has all of it. */
  takenElsewhere(loads: readonly Load[]): void { this.sediment.heard(loads, WASH_SECONDS) }

  /** Where several players stand at the same dam, one of them washes its soil away for all. */
  private ownCurrent(): Current {
    const { water: { current }, companions, ground: { nz, minX, cell } } = this.stage
    if (companions.all.length === 0) return current
    return { ...current, depth: (c) => (companions.keeps(minX + (Math.floor(c / nz) + 0.5) * cell, FAR.last) ? current.depth(c) : 0) }
  }
}
