import { loudness, type Settings } from '../config/settings'
import { Ambience } from './ambience'
import { hearingOf } from './hearing'
import { MusicPlayer, type Scene } from './music'
import { regionAt, Whereabouts } from './regions'

/** Starts on the first click (browsers demand that) and stays silent if audio is missing. */
export class Audio {
  ambience: Ambience | null = null
  private music: MusicPlayer | null = null
  private context: AudioContext | null = null
  private readonly whereabouts = new Whereabouts()
  private settings: Settings | null = null
  /** Whether the weather of the settings came by itself. */
  private byItself = false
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

  /** `byItself`: nobody has chosen the new weather, so the music may take its time. */
  apply(settings: Settings, byItself = false): void {
    const { music, effects } = loudness(settings)
    const { settings: before } = this
    this.settings = settings
    // Whoever only turns the volume has not chosen the weather that is just coming up.
    if (settings.season !== before?.season || settings.weather !== before.weather) this.byItself = byItself
    this.ambience?.setVolume(effects)
    this.music?.setVolume(music)
    this.choose()
  }

  /** Call for every picture. `ears` is where one listens: the music follows the land there. `stillness` 0..1: how long the player has been sitting still. */
  update(ears: { readonly x: number; readonly z: number }, stillness = 0): void {
    const { music, context } = this
    if (!music || !context) return
    this.whereabouts.update(ears, regionAt(ears.x, ears.z), context.currentTime - this.asked)
    this.asked = context.currentTime
    this.choose()
    music.stepBack(hearingOf(stillness).music)
    music.update()
  }

  /** Before the first picture nobody knows where the walk begins, and there is no music yet. */
  private choose(): void {
    const { settings, whereabouts: { now: region } } = this
    if (settings && region) this.music?.play({ season: settings.season, weather: settings.weather, region }, this.byItself)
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
