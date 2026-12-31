import { STEP } from '../../physics/physicsWorld'
import type { Layout } from '../../world/layout'
import type { Onlooker } from '../systems/watching'
import { planFlight, type Flight, type FlightPose } from './flight'

/** What a flight needs of the forest. */
export interface Watched {
  /** It is alive where the camera is, and so much of the year has passed, from 0 to 1. */
  watch(onlooker: Onlooker, share: number): void
  /** The settings of the player are others now, and everybody has heard of them. The season of the flight counts all the same. */
  remind(): void
  /** The camera is gone: it is alive around the player again, in the season that they chose. */
  leave(): void
}

/** Where the flight is shown. All of it comes from outside, so that the show itself needs no browser. */
export interface FlightStage {
  /** Hides the picture while the camera jumps to another part of the forest, and shows it again. */
  readonly curtain: { close(): Promise<void>; open(): Promise<void> }
  /** The name of the place that the camera has turned to. */
  readonly caption: { open(): void; close(): void; name(place: string | null): void }
  /**
   * After a jump of the camera the next pictures take long: the forest there is made, and the graphics card gets it.
   * Done when they are drawn and the forest has lived for so many seconds.
   */
  readonly settle: (seconds: number) => Promise<void>
  /** The flight is over, and the camera is back in the head of the player. */
  readonly onOver: () => void
  /** The flight could not begin. */
  readonly onFailed: (error: unknown) => void
}

/** How long a flight has gone on, how long one of its rounds takes, and the place that it shows, if any. */
export interface FlightState { readonly seconds: number; readonly round: number; readonly place: string | null }

/**
 * Seconds in the dark before the camera is seen. Over the lake nothing has ever moved: what lies there comes to rest,
 * and the water begins to run. Around the player nothing is new.
 */
const CALM = { lake: 0.6, player: 0 } as const

/**
 * `leaving`: the picture goes dark, the camera is still in the head of the player. `ready`: the camera is over the lake,
 * unseen. `aloft`: it flies. `landing`: it still flies while the picture goes dark.
 */
type Phase = 'no' | 'leaving' | 'ready' | 'aloft' | 'landing'

/**
 * The flight over the forest from its first dark moment to its last: when the camera leaves the player, how far it has
 * flown, and when it comes back. It goes up the stream and down again until somebody has seen enough. Only the camera moves:
 * the forest is told where it is, and the player stays.
 */
export class FlightShow {
  private phase: Phase = 'no'
  /** The way of the camera, worked out for the first flight. The forest is the same every time, and so is the way. */
  private flight: Flight | null = null
  /** Seconds that the camera has flown, in all rounds together. */
  private flown = 0
  private forest: Watched | null = null

  constructor(private readonly stage: FlightStage) {}

  /** From the moment the flight was asked for until the camera is back with the player. */
  get on(): boolean { return this.phase !== 'no' }

  /** Null while the camera is in the head of the player. */
  get state(): FlightState | null {
    return this.flight && this.apart ? { seconds: this.flown, round: this.flight.seconds, place: this.flight.sightAt(this.flown) } : null
  }

  private get apart(): boolean { return this.phase === 'ready' || this.phase === 'aloft' || this.phase === 'landing' }

  begin(forest: Watched, layout: Layout): void {
    if (this.phase !== 'no') return
    this.phase = 'leaving'
    this.forest = forest
    this.takeOff(forest, layout).catch((error: unknown) => {
      this.abandon()
      this.stage.onFailed(error)
    })
  }

  private async takeOff(forest: Watched, layout: Layout): Promise<void> {
    await this.stage.curtain.close()
    // The walk may have begun meanwhile.
    if (this.phase !== 'leaving') return
    this.flight ??= planFlight(layout)
    this.flown = 0
    this.phase = 'ready'
    // The lake is made at once: nothing moves for a moment, which nobody sees.
    this.look(forest, this.flight)
    await this.stage.settle(CALM.lake)
    if (this.phase !== 'ready') return
    this.stage.caption.open()
    this.phase = 'aloft'
    await this.stage.curtain.open()
  }

  /** The player has seen enough: back to where the walk begins. Only a flight that can be seen is ended. */
  async land(): Promise<void> {
    if (this.phase !== 'aloft') return
    this.phase = 'landing'
    await this.stage.curtain.close()
    if (this.phase !== 'landing') return
    this.stop()
    await this.stage.settle(CALM.player)
    this.stage.onOver()
    await this.stage.curtain.open()
  }

  /** The flight is given up at once, because a walk begins: the camera is in the head of the player, and nothing hides the picture. */
  abandon(): void {
    if (this.phase === 'no') return
    this.stop()
    void this.stage.curtain.open()
  }

  /** The forest is alive around the player again. A jump of the camera: the picture should be dark, or change anyway. */
  private stop(): void {
    const watched = this.apart
    this.phase = 'no'
    this.stage.caption.close()
    if (watched) this.forest?.leave()
    this.forest = null
  }

  /** Call it right after everybody has heard of new settings: music or frogs of another season must not begin. */
  remind(): void { if (this.apart) this.forest?.remind() }

  /** The camera goes on by one step of the simulation, and the forest comes to life where it is. Before that step. */
  step(): void {
    const { flight, forest } = this
    if (!flight || !forest || (this.phase !== 'aloft' && this.phase !== 'landing')) return
    this.flown += STEP
    this.look(forest, flight)
  }

  /** The forest hears where the camera is by now. */
  private look(forest: Watched, flight: Flight): void {
    forest.watch({ ...flight.poseAt(this.flown), passes: flight.passes }, flight.yearAt(this.flown))
  }

  /** The camera between the last two steps, `alpha` of the way from one to the other. Null while it is in the head of the player. */
  cameraAt(alpha: number): FlightPose | null {
    return this.flight && this.apart ? this.flight.poseAt(Math.max(0, this.flown + (alpha - 1) * STEP)) : null
  }

  /** Once for every picture: the name of the place in view. */
  show(): void {
    if (this.flight && this.phase !== 'no') this.stage.caption.name(this.phase === 'aloft' ? this.flight.sightAt(this.flown) : null)
  }

  /** For tests: the flight goes on from so many seconds after its beginning. Nobody waits minutes for the spring. */
  skip(seconds: number): void {
    if (this.phase === 'aloft') this.flown = seconds
  }
}
