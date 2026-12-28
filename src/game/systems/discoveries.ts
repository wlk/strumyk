import { discover, LANDMARKS, shovelLandmark, type Landmark } from '../../world/landmarks'
import { every, NOTICE_SECONDS } from './clock'
import { Handiwork } from './handiwork'
import { ShovelPlace } from './shovelPlace'
import type { Stage, System } from './stage'

/** The player found a place that belongs on the map. */
export interface DiscoveryEvent { readonly type: 'discovery'; readonly landmark: Landmark }

/** Places the player has been to. */
export class Discoveries implements System {
  private known: ReadonlySet<string> = new Set()
  private readonly isDue = every(NOTICE_SECONDS)

  constructor(private readonly stage: Stage) {}

  get places(): readonly string[] { return [...this.known] }
  get discovered(): readonly Landmark[] { return this.landmarks.filter(({ id }) => this.known.has(id)) }
  recall(places: readonly string[]): void { this.known = new Set(places) }
  /** A place is not where it was: it has to be found again. */
  forget(place: string): void { this.known = new Set([...this.known].filter((id) => id !== place)) }

  step(): void {
    if (!this.isDue()) return
    const { feet } = this.stage.player
    const { known, found } = discover(this.known, this.landmarks, feet.x, feet.z)
    this.known = known
    for (const landmark of found) this.stage.events.add({ type: 'discovery', landmark })
  }

  /** The shovel is a place of its own as long as nobody carries it. */
  private get landmarks(): readonly Landmark[] {
    const { physics } = this.stage
    const { id } = this.stage.get(ShovelPlace)
    const shovel = physics.items.get(id)
    if (!shovel?.body.isEnabled() || this.stage.get(Handiwork).gear.hands.item?.id === id || physics.isTaken(id)) return LANDMARKS
    const { x, z } = shovel.body.translation()
    return [...LANDMARKS, shovelLandmark(x, z)]
  }
}
