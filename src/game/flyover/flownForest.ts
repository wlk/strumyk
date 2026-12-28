import type { Season, Settings } from '../../config/settings'
import type { Simulation } from '../simulation'
import { Animals } from '../systems/animals'
import { Environment } from '../systems/environment'
import { Frogs } from '../systems/frogs'
import { Watching, type Onlooker } from '../systems/watching'
import { Woods } from '../systems/woods'
import type { Watched } from './show'
import { clearDayIn, planYear, type MomentOfYear } from './year'

/**
 * The forest while a camera flies over it: alive where the camera is, and going through a year of clear days on the way. When the
 * camera is gone, it is the forest of the player again, with the season and the weather that they chose.
 */
export class FlownForest implements Watched {
  private readonly momentAt: (share: number) => MomentOfYear
  private season: Season | null = null
  /** The settings of the player that the forest was last told of. */
  private own: Settings | null = null

  /**
   * `settingsNow` are the player's own, which may change meanwhile. `onSeason` hears of every season, and in the end of those
   * settings: music and birds go by them.
   */
  constructor(private readonly sim: Pick<Simulation, 'get'>, private readonly settingsNow: () => Settings, private readonly onSeason: (settings: Settings) => void) {
    this.momentAt = planYear(settingsNow())
  }

  watch(onlooker: Onlooker, share: number): void {
    const moment = this.momentAt(share)
    this.sim.get(Environment).guide(moment)
    this.sim.get(Watching).watch(onlooker)
    const own = this.settingsNow()
    // Their weather may change by itself meanwhile, and then everybody has just heard of a shower that nobody here sees.
    if (moment.season === this.season && own === this.own) return
    // Nobody sees the first season come: the trees are ready for it at once.
    if (this.season === null) this.sim.get(Woods).settle()
    this.season = moment.season
    this.own = own
    this.live(clearDayIn(moment.season, own))
  }

  leave(): void {
    this.sim.get(Environment).guide(null)
    this.sim.get(Watching).watch(null)
    this.sim.get(Woods).settle()
    this.season = null
    this.own = null
    this.live(this.settingsNow())
  }

  /** Animals and frogs come and go with the season, and what is heard changes. */
  private live(settings: Settings): void {
    this.sim.get(Animals).configure(settings)
    this.sim.get(Frogs).configure(settings)
    this.onSeason(settings)
  }
}
