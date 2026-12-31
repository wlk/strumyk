import { Queue } from '../core/queue'
import type { FootDeed, IceEvent, LeavesEvent } from './footwork'
import type { GearEvent } from './gear'
import type { CallEvent, StirEvent } from './systems/animals'
import type { BrushEvent } from './systems/brushing'
import type { ImpactEvent } from './systems/collisions'
import type { DiscoveryEvent } from './systems/discoveries'
import type { StepEvent } from './systems/footsteps'
import type { FlushEvent } from './systems/flock'
import type { PlopEvent } from './systems/frogs'
import type { ScrapeEvent } from './systems/pushing'
import type { WeatherEvent } from './systems/skies'
import type { SplashEvent } from './systems/splashes'
import type { ShakeDeed, ShakeEvent } from './systems/woods'

/**
 * Everything that the simulation reports to picture and sound. One line for each kind, by the alphabet: two people who add
 * something mostly do it in different places. What an event consists of stands in the file that it comes from.
 */
export type GameEvent =
  | BrushEvent
  | CallEvent
  | DiscoveryEvent
  | FlushEvent
  | Exclude<GearEvent, { readonly type: 'shakeTree' | 'stood' }>
  | IceEvent
  | ImpactEvent
  | LeavesEvent
  | PlopEvent
  | ScrapeEvent
  | ShakeEvent
  | SplashEvent
  | StepEvent
  | StirEvent
  | WeatherEvent

export type EventType = GameEvent['type']
export type EventOf<T extends EventType> = Extract<GameEvent, { readonly type: T }>

/** What this player did to the forest that the others in the room cannot see for themselves. */
export type Deed =
  | FootDeed
  | ShakeDeed

/**
 * What a player tells the others of what happened where they are, as it is told. A splash comes without its drops: they are
 * thrown up again by everybody who hears of it. A step and a kick into leaves come without how deep these are: everybody has
 * the same leaves and looks for themselves.
 */
interface ToldEvents {
  readonly impact: ImpactEvent
  readonly leaves: Omit<LeavesEvent, 'depth'>
  readonly scrape: ScrapeEvent
  readonly soil: EventOf<'soil'>
  readonly splash: Omit<SplashEvent, 'drops'>
  readonly step: Omit<StepEvent, 'leaves'>
}
export type Told = ToldEvents[keyof ToldEvents]
export type ToldOf<T extends Told['type']> = ToldEvents[T]
/** The same as it is reported here. */
export type Telling = EventOf<Told['type']>

const TOLD: Readonly<Record<Telling['type'], true>> = {
  impact: true,
  leaves: true,
  scrape: true,
  soil: true,
  splash: true,
  step: true,
}
export const concernsOthers = (event: GameEvent): event is Telling => event.type in TOLD

/** What to do about which kind of event. */
export type Handlers<Rest extends readonly unknown[] = readonly []> = { readonly [T in EventType]?: (event: EventOf<T>, ...rest: Rest) => void }

/** Only here the compiler has to be told that an event goes to the handler of its own kind. */
export const handleWith = <Rest extends readonly unknown[]>(handlers: Handlers<Rest>, event: GameEvent, ...rest: Rest): void => {
  (handlers[event.type] as ((event: GameEvent, ...rest: Rest) => void) | undefined)?.(event, ...rest)
}

/** `own` is false for what another player told: their simulation has done already whatever everybody has to be told of. */
type Reaction<T extends EventType> = (event: EventOf<T>, own: boolean) => void

/** What happens in the forest. Systems can react to it at once, picture and sound take all of it after the step. */
export class Happenings {
  private readonly queue = new Queue<GameEvent>()
  private readonly reactions: Handlers<readonly [own: boolean]>[] = []

  on<T extends EventType>(type: T, react: Reaction<T>): void { this.reactions.push({ [type]: react }) }

  add(event: GameEvent, own = true): void {
    this.queue.add(event)
    for (const reaction of this.reactions) handleWith(reaction, event, own)
  }

  take(): readonly GameEvent[] { return this.queue.take() }
}
