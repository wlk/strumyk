import type { Season, Weather } from '../config/settings'
import { clamp01, lerp } from '../core/math'
import { createRandom, type Random } from '../core/random'
import { Composer, type Bar } from './composer'
import { Instruments, seatsFor, type Seats, type Sounding } from './instruments'
import { pieceFor } from './pieces'
import type { Region } from './regions'
import { roomSamples } from './timbres'

/** What the music goes by. */
export interface Scene { readonly season: Season; readonly weather: Weather; readonly region: Region }

/** The next bar is written so long before it is due, seconds. */
const LOOKAHEAD = 1.2
/** A bar that comes too late begins so much later, seconds, as a whole: a note that begins in its middle clicks. */
const LATE = 0.05
/**
 * How long one piece goes over into the next, seconds. Whoever changes season or weather hears it soon. When only the land has
 * changed, or the weather by itself, the old piece finishes its bar and the change is slow: nobody should notice the moment.
 */
const FADE = { first: 1.5, asked: 5, drifted: 10 } as const
/** The first bar comes so much later than the change, seconds. */
const PAUSE = { first: 0.3, asked: 1.5, drifted: 0 } as const
/** An old piece fades like a sound that dies away. After so many of its fades nothing is left of it. */
const OVER = 1.7
/** Seconds of the sound that comes back from the forest. */
const ROOM = 6
/** Whoever sits and listens to the forest has the music further away. Smaller changes than `least` are not worth it, and nobody should notice when it happens. */
const BACK = { least: 0.01, seconds: 1.5 } as const

const isSame = (a: Scene, b: Scene): boolean => a.season === b.season && a.weather === b.weather && a.region === b.region

/** Everything that one piece plays through, so that it can come and go as a whole. */
interface Stage {
  readonly scene: Scene
  readonly composer: Composer
  readonly seats: Seats
  /** Its share that is heard directly, and the one that comes back from the forest. */
  readonly parts: readonly { readonly gain: GainNode; readonly level: number }[]
  /** When it began to come in, and when it was there, seconds. */
  readonly begins: number
  readonly full: number
}

/** Plays the endless music of the forest, one piece at a time. */
export class MusicPlayer {
  private readonly output: GainNode
  /** Behind the volume: how far the music stands back, whatever the player has set. */
  private readonly behind: GainNode
  private readonly reverb: ConvolverNode
  private readonly instruments: Instruments
  private stage: Stage | null = null
  private wanted: Scene | null = null
  /** What comes after the bar that was written last. */
  private coming: Bar | null = null
  private resting = false
  private sounding: readonly Sounding[] = []
  private leaving: readonly { readonly stage: Stage; readonly until: number }[] = []
  private silent = false
  private share = 1
  private nextBar = 0
  private count = 0

  constructor(private readonly context: BaseAudioContext, destination: AudioNode, private readonly random: Random = createRandom(Date.now() & 0xffff)) {
    this.output = context.createGain()
    this.output.gain.value = 0
    this.behind = context.createGain()
    this.output.connect(this.behind).connect(destination)
    this.instruments = new Instruments(context, random)
    this.reverb = context.createConvolver()
    this.reverb.buffer = this.room()
    this.reverb.connect(this.output)
  }

  /** What is played, or about to be. */
  get now(): Scene | null { return this.stage?.scene ?? null }
  /** How many pieces have begun. */
  get changes(): number { return this.count }
  /** Whether the piece holds its breath. */
  get isResting(): boolean { return this.resting }

  get level(): number { return this.output.gain.value }

  setVolume(volume: number): void {
    this.silent = volume === 0
    this.output.gain.setTargetAtTime(volume * volume * 0.9, this.context.currentTime, 0.4)
  }

  /** So much of it is left for somebody who listens to the forest, 0..1. */
  stepBack(share: number): void {
    if (Math.abs(share - this.share) < BACK.least) return
    this.share = share
    this.behind.gain.setTargetAtTime(share, this.context.currentTime, BACK.seconds)
  }

  /** Says what fits now. Another season or weather is heard at once, unless it came `byItself`. That and another land are heard when the bar is over. */
  play(scene: Scene, byItself = false): void {
    this.wanted = scene
    const { now } = this
    if (!now) this.begin(scene, this.context.currentTime, 'first')
    else if (!byItself && (now.season !== scene.season || now.weather !== scene.weather)) this.begin(scene, this.context.currentTime, 'asked')
  }

  /** Call often: writes the next bar shortly before it is due. */
  update(): void {
    const { stage, wanted, context: { currentTime: time } } = this
    if (!stage || !wanted) return
    this.clear(time)
    const hasDrifted = !isSame(wanted, stage.scene)
    if (this.nextBar < time + LATE) this.nextBar = time + LATE // the page was busy or asleep, or the music switched off
    else if (this.nextBar > time + LOOKAHEAD && !(hasDrifted && this.resting)) return this.prepare(stage)
    if (hasDrifted) this.begin(wanted, this.resting ? time + LATE : this.nextBar, 'drifted')
    if (!this.silent) this.write(this.stage!)
  }

  /** A bar is composed long before it is written. Until then its plucked notes are made one by one: all of them at once would hold up the picture. */
  private prepare({ composer }: Stage): void {
    if (this.silent) return
    this.coming ??= composer.next()
    this.instruments.prepare(this.coming.notes)
  }

  private write({ composer, seats }: Stage): void {
    const { seconds, notes } = this.coming ?? composer.next()
    this.coming = null
    this.resting = notes.length === 0
    this.sounding = [
      ...this.sounding.filter(({ until }) => until > this.context.currentTime),
      ...notes.flatMap((note) => this.instruments.play(note, this.nextBar + note.start, composer.piece.brightness, seats)),
    ]
    this.nextBar += seconds
  }

  /** The old piece rings out while the new one comes in. */
  private begin(scene: Scene, at: number, why: keyof typeof FADE): void {
    if (this.stage) this.leave(this.stage, at, FADE[why])
    const piece = pieceFor(scene.season, scene.weather, scene.region)
    const parts = ([[this.output, 1 - piece.space * 0.55], [this.reverb, piece.space]] as const).map(([into, level]) => {
      const gain = this.context.createGain()
      // A new gain is 1 until then.
      gain.gain.value = 0
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(level, at + FADE[why])
      gain.connect(into)
      return { gain, level }
    })
    this.stage = { scene, composer: new Composer(piece, this.random), parts, seats: seatsFor(this.context, ...parts.map(({ gain }) => gain)), begins: at, full: at + FADE[why] }
    this.nextBar = at + PAUSE[why]
    this.coming = null
    this.resting = false
    this.count++
  }

  private leave(stage: Stage, at: number, fade: number): void {
    const { currentTime: time } = this.context
    const share = (when: number): number => clamp01((when - stage.begins) / (stage.full - stage.begins))
    for (const { gain: { gain }, level } of stage.parts) {
      // A piece that is still coming in turns back: without this it would go on until it is loud.
      gain.cancelScheduledValues(0)
      gain.setValueAtTime(lerp(0, level, share(time)), time)
      gain.linearRampToValueAtTime(lerp(0, level, share(at)), Math.max(at, time + 0.01))
      gain.setTargetAtTime(0, Math.max(at, time + 0.01), fade / 3)
    }
    const until = at + fade * OVER
    for (const { source, until: ends } of this.sounding) if (ends > until) source.stop(until)
    this.sounding = []
    this.leaving = [...this.leaving, { stage, until: until + 0.2 }]
  }

  /** Takes away what has faded. */
  private clear(time: number): void {
    if (!this.leaving.some(({ until }) => until < time)) return
    for (const { stage: { parts, seats }, until } of this.leaving) if (until < time) for (const node of [...seats, ...parts.map(({ gain }) => gain)]) node.disconnect()
    this.leaving = this.leaving.filter(({ until }) => until >= time)
  }

  private room(): AudioBuffer {
    const { context, random } = this
    const [left, right] = [roomSamples(context.sampleRate, ROOM, random), roomSamples(context.sampleRate, ROOM, random)]
    const buffer = context.createBuffer(2, left.length, context.sampleRate)
    buffer.copyToChannel(left, 0)
    buffer.copyToChannel(right, 1)
    return buffer
  }
}
