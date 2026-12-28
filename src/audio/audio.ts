import { loudness, type Settings } from '../config/settings'
import { Ambience } from './ambience'
import { hearingOf } from './hearing'
import { MusicPlayer, type Scene } from './music'
import { regionAt, Whereabouts } from './regions'

/** What the music has to know besides the place. */
export interface Listening {
  /** 0..1: how long the player has been sitting still. */
  readonly stillness?: number
  /** The weather of the settings is only coming up, and nobody has chosen it: the music may take its time as well. */
  readonly isDrifting?: boolean
}

/** Starts on the first click (browsers demand that) and stays silent if audio is missing. */
export class Audio {
  ambience: Ambience | null = null
  private music: MusicPlayer | null = null
  private context: AudioContext | null = null
  private readonly whereabouts = new Whereabouts()
  private settings: Settings | null = null
  /** When somebody last said where the ears are, seconds of the audio clock. */
  private asked = 0

  start(settings: Settings): void {
    if (this.context) {
      // Phones also stop the sound on their own, for a call or in the background; iOS calls that 'interrupted'.
      // Without a touch they may refuse to go on: the next touch tries again.
      if (this.context.state !== 'running') this.context.resume().catch(() => undefined)
      return
    }
    try {
      const context = new AudioContext()
      const limiter = context.createDynamicsCompressor()
      limiter.threshold.value = -14
      limiter.connect(context.destination)
      this.context = context
      this.ambience = new Ambience(context, limiter)
      this.music = new MusicPlayer(context, limiter)
      this.apply(settings)
    } catch (error) {
      console.warn('Sound is not available, playing silently.', error)
    }
  }

  /** How loud, at once. Another season or weather is heard with the next picture. */
  apply(settings: Settings): void {
    const { music, effects } = loudness(settings)
    this.settings = settings
    this.ambience?.setVolume(effects)
    this.music?.setVolume(music)
  }

  /** Call for every picture. `ears` is where one listens: the music follows the land there. */
  update(ears: { readonly x: number; readonly z: number }, { stillness = 0, isDrifting = false }: Listening = {}): void {
    const { music, context, settings, whereabouts } = this
    if (!music || !context) return
    whereabouts.update(ears, regionAt(ears.x, ears.z), context.currentTime - this.asked)
    this.asked = context.currentTime
    const { now: region } = whereabouts
    if (settings && region) music.play({ season: settings.season, weather: settings.weather, region }, isDrifting)
    music.stepBack(hearingOf(stillness).music)
    music.update()
  }

  /** What the music goes by, and how many pieces have begun. */
  get piece(): (Scene & { readonly changes: number }) | null {
    const { music } = this
    return music?.now ? { ...music.now, changes: music.changes } : null
  }
  /** How loud both parts are at this moment; null before the first click. */
  get levels(): { readonly music: number; readonly effects: number } | null {
    return this.music && this.ambience ? { music: this.music.level, effects: this.ambience.level } : null
  }
  get running(): boolean { return this.context?.state === 'running' }

  /** Nothing to hear while the page is hidden. */
  pause(): void { this.context?.suspend().catch(() => undefined) }
  /** Continue if there was sound before. */
  resume(settings: Settings): void { if (this.context) this.start(settings) }
}
