import { NO_SIGHTS, seeSights, type Sight } from '../../world/sights'
import { every, NOTICE_SECONDS } from './clock'
import type { Stage, System } from './stage'

/** Things worth a word that the player comes across for the first time. */
export class Sightseeing implements System {
  private known: ReadonlySet<Sight> = NO_SIGHTS
  private readonly isDue = every(NOTICE_SECONDS)

  constructor(private readonly stage: Stage) {}

  get seen(): readonly Sight[] { return [...this.known] }
  recall(sights: readonly Sight[]): void { this.known = new Set(sights) }

  step(): void {
    if (!this.isDue()) return
    const { seen, news } = seeSights(this.known, this.stage.player.feet)
    this.known = seen
    for (const notice of news) this.stage.events.add({ type: 'notice', notice })
  }
}
