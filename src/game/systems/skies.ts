import { isSameWeather, type Settings, type Weather } from '../../config/settings'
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

  /** Also called for all other settings, and for every change that came from here. */
  configure(settings: Settings): void {
    const { settings: before } = this
    this.settings = settings
    if (isSameWeather(settings, before) && settings.weatherChanges === before.weatherChanges) return
    this.usual = settings.intensity
    this.left = CHOSEN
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

  /** This weather comes slowly. Called from outside when another player in the room told of it: they also say when it goes again. */
  follow({ weather, intensity }: Pick<WeatherEvent, 'weather' | 'intensity'>): void {
    this.settings = { ...this.settings, weather, intensity }
    this.left = longest(weather)
    this.stage.get(Environment).drift(this.settings)
  }
}
