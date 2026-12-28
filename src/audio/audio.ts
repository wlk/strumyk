import { loudness, type Settings } from '../config/settings'
import { Ambience } from './ambience'
import { hearingOf } from './hearing'
import { MusicPlayer } from './music'
import { chooseMood, type MoodName } from './score'

/** Starts on the first click (browsers demand that) and stays silent if audio is missing. */
export class Audio {
  ambience: Ambience | null = null
  private music: MusicPlayer | null = null
  private context: AudioContext | null = null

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

  apply(settings: Settings): void {
    const { music, effects } = loudness(settings)
    this.ambience?.setVolume(effects)
    this.music?.setVolume(music)
    this.music?.play(chooseMood(settings.season, settings.weather))
  }

  /** `stillness` 0..1: how long the player has been sitting still. */
  update(stillness = 0): void {
    this.music?.stepBack(hearingOf(stillness).music)
    this.music?.update()
  }

  get mood(): MoodName | null { return this.music?.currentMood ?? null }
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
