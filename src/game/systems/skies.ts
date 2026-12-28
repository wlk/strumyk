import { isSameSky, type Climate, type Settings, type Weather } from '../../config/settings'
import { longest, nextSpell } from '../../config/spells'
import { createRandom, seedOf } from '../../core/random'
import { STEP } from '../../physics/physicsWorld'
import { Clock } from './clock'
import { Environment } from './environment'
import type { Stage, System } from './stage'

/** The weather begins to change by itself. Whoever hears of it gives the new settings to the whole simulation, like those that a player chooses. */
export interface WeatherEvent { readonly type: 'weather'; readonly weather: Weather; readonly intensity: number }

/** Whoever chose a weather, or begins a walk with it, keeps it for so long, seconds. */
const CHOSEN = 240
/** In a room the first player decides. Each of the others waits so much longer, seconds: no time passes for somebody whose tab is hidden. */
const TURN = 20

/** Weather goes on by itself: clouds gather, a shower passes, the sun returns. */
export class Skies implements System {
  private settings: Settings
  /** How strong the player likes the weather, 0..1. */
  private usual: number
  /** Seconds until it changes. */
  private left = CHOSEN

  constructor(private readonly stage: Stage) {
    this.settings = stage.settings
    this.usual = stage.settings.intensity
  }

  /** Also called for all other settings, and for every change that came from here. Weather that `follow` was not told of was chosen by somebody. */
  configure(settings: Settings): void {
    const { settings: before } = this
    this.settings = settings
    // Not whenever the wind changes: a heavy shower would become what the player likes.
    if (settings.intensity !== before.intensity) this.usual = settings.intensity
    if (!isSameSky(settings, before) || settings.weatherChanges !== before.weatherChanges) this.left = CHOSEN
  }

  /** Somebody chose the weather. It may be the one that is just coming up: then no setting is different, but they want it now, and for a while. */
  choose(): void {
    this.left = CHOSEN
    this.stage.get(Environment).hurry()
  }

  /** For tests and pictures: nobody waits four minutes. */
  hurry(): void { this.left = 0 }

  step(): void {
    if (!this.settings.weatherChanges) return
    this.left -= STEP
    if (this.left > -TURN * this.stage.companions.earlier) return
    // Every walk has weather of its own, because nobody ever stands at the same place at the same time. In a test everybody does.
    const { feet: { x, z } } = this.stage.player
    const random = createRandom(seedOf([x, z, this.stage.get(Clock).time].map((value) => value.toFixed(3)).join()))
    const { weather, intensity, seconds } = nextSpell(random, this.settings, this.usual)
    this.follow({ weather, intensity })
    this.left = seconds
    this.stage.events.add({ type: 'weather', weather, intensity })
  }

  /**
   * This weather is not what the player here chose, nor how strong it is, and it comes slowly. Called from outside when another player in the room
   * told of it, and for whoever comes in and finds it: the others also say when it goes again. `begins`: it is not there already, with only the
   * season or the wind changing below it.
   */
  follow(climate: Pick<Climate, 'weather' | 'intensity'> & Partial<Climate>, begins = true): void {
    const { weather, intensity } = climate
    this.settings = { ...this.settings, ...(begins ? climate : { weather, intensity }) }
    if (!begins) return
    // One of the others may have chosen it a moment ago.
    this.left = Math.max(CHOSEN, longest(weather))
    this.stage.get(Environment).drift(this.settings)
  }
}
