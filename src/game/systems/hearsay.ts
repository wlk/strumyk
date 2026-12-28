import type { Deed, GameEvent, Told, ToldOf } from '../events'
import { Footsteps } from './footsteps'
import { Splashes } from './splashes'
import type { Stage } from './stage'
import { Treading } from './treading'
import { Woods } from './woods'

type Hear<T extends Told['type']> = (event: ToldOf<T>, spray: boolean) => GameEvent
type Repeat<T extends Deed['type']> = (deed: Extract<Deed, { readonly type: T }>) => void

/** What other players did where they are is seen, heard and felt here too. Nothing of it may be told again, or it echoes for ever. */
export class Hearsay {
  constructor(private readonly stage: Stage) {}

  /**
   * Something happened where another player is. Returns what this simulation reports of it, which must not be told to the
   * others again. `spray` is false for a splash of somebody who tells of more than a walker makes: it throws up nothing.
   */
  hear(event: Told, spray = true): GameEvent { return (this.hearing[event.type] as Hear<Told['type']>)(event, spray) }

  /** Do what another player did: the same ice breaks, the same tree drops its snow. */
  repeat(deed: Deed): void { (this.repeating[deed.type] as Repeat<Deed['type']>)(deed) }

  private readonly hearing: { readonly [T in Told['type']]: Hear<T> } = {
    impact: (event) => this.pass(event),
    leaves: (event) => this.pass({ ...event, depth: this.stage.get(Footsteps).leavesUnder('leaves', event.position) }),
    scrape: (event) => this.pass(event),
    soil: (event) => this.pass(event),
    splash: (event, spray) => {
      const splashes = this.stage.get(Splashes)
      const pool = splashes.poolAt(event.position)
      splashes.shove(event.position, event.size, event.strength)
      return splashes.splash(event, { pool, spray, own: false })
    },
    step: (event) => {
      const footsteps = this.stage.get(Footsteps)
      if (event.surface === 'water') footsteps.wade(event.position)
      return this.pass({ ...event, leaves: footsteps.leavesUnder(event.surface, event.position) })
    },
  }

  private readonly repeating: { readonly [T in Deed['type']]: Repeat<T> } = {
    ice: ({ x, z, radius, force, load }) => { this.stage.get(Treading).footwork.breakIce(x, z, radius, force, false, load) },
    mark: ({ footfall, print }) => this.stage.get(Treading).marks.add(footfall, print),
    shake: (deed) => this.stage.get(Woods).shake(deed, false),
  }

  private pass(event: GameEvent): GameEvent {
    this.stage.events.add(event, false)
    return event
  }
}
