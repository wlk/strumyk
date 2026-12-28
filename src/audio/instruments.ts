import { clamp } from '../core/math'
import { between, type Random } from '../core/random'
import { noiseOf } from './samples'
import type { Note, Voice } from './score'
import { FLUTE, hertz, PLUCK_RATE, REED, STRINGS, stringSamples, tineSamples, vowelAt, type Harmonics } from './timbres'

/** Where the players sit, from the left ear to the right one. Notes share these few nodes instead of having one each. */
const SEATS = [-0.42, -0.28, -0.14, 0, 0.14, 0.28, 0.42] as const
export type Seats = readonly StereoPannerNode[]
export const seatsFor = (context: BaseAudioContext, ...outputs: readonly AudioNode[]): Seats => SEATS.map((pan) => {
  const seat = context.createStereoPanner()
  seat.pan.value = pan
  for (const output of outputs) seat.connect(output)
  return seat
})
/** The seat of each instrument, and how far from it its notes may come: chords surround the listener, a tune has its place. */
const SITS: Readonly<Record<Voice, readonly [seat: number, around: number]>> = {
  bell: [3, 3], drone: [3, 0], flute: [5, 0], glass: [3, 3], harp: [1, 1], horn: [0, 1], kalimba: [5, 1], pad: [3, 3], piano: [4, 1], pluck: [2, 1], reed: [2, 0], strings: [3, 3], voices: [3, 3],
}

type HeldVoice = 'drone' | 'flute' | 'glass' | 'horn' | 'pad' | 'reed' | 'strings' | 'voices'
type Wave = 'sine' | 'triangle' | 'sawtooth' | 'flute' | 'reed' | 'vowel'
/** An instrument that holds its notes. */
interface Held {
  /** An oscillator for each, and how far they are out of tune with each other, cents: that makes one voice into several. */
  readonly waves: readonly Wave[]
  readonly spread: number
  /** Notes higher than this are taken away: hertz, or a share of the brightness of the piece. */
  readonly cutoff?: { readonly hertz: number } | { readonly share: number }
  /** Seconds in which a note comes and goes: a third of its length, but not less and not more than this. */
  readonly attack: readonly [least: number, most: number]
  readonly release: readonly [least: number, most: number]
  readonly level: number
  /** So much louder is the note of a tune than one of a chord. */
  readonly tune?: number
  /** Trembling of a long note of a tune, cents. Chords lie still. */
  readonly vibrato?: number
  /** Breath in the sound, compared to the note. */
  readonly breath?: number
}
const HELD: Readonly<Record<HeldVoice, Held>> = {
  drone: { waves: ['sine', 'triangle', 'sine'], spread: 4, cutoff: { hertz: 260 }, attack: [4.5, 4.5], release: [5, 5], level: 0.13 },
  flute: { waves: ['flute'], spread: 0, attack: [0.09, 0.22], release: [0.16, 0.6], level: 0.066, vibrato: 9, breath: 0.4 },
  glass: { waves: ['sine', 'sine', 'triangle'], spread: 2.6, attack: [0.35, 3.4], release: [1.4, 4.5], level: 0.032, tune: 1.3 },
  horn: { waves: ['sawtooth', 'triangle'], spread: 3, cutoff: { hertz: 420 }, attack: [1.2, 2], release: [1.5, 3], level: 0.09 },
  pad: { waves: ['sawtooth', 'sawtooth', 'triangle'], spread: 7, cutoff: { share: 1 }, attack: [1, 3.2], release: [2, 4], level: 0.05 },
  reed: { waves: ['reed'], spread: 0, cutoff: { hertz: 1100 }, attack: [0.12, 0.3], release: [0.16, 0.5], level: 0.07, vibrato: 4 },
  strings: { waves: ['sawtooth', 'sawtooth', 'sawtooth'], spread: 11, cutoff: { share: 1.25 }, attack: [0.4, 3], release: [0.5, 4], level: 0.042, tune: 1.5, vibrato: 8 },
  voices: { waves: ['vowel', 'vowel', 'vowel'], spread: 13, attack: [0.6, 3], release: [1.2, 4], level: 0.045 },
}
/** A note longer than this belongs to a chord, seconds. */
const CHORD = 7
/** Trembles so many times a second, and only after this share of the note. */
const VIBRATO = { hertz: [4.3, 5.1], after: 0.35 } as const
/** Breath is noise around the second harmonic. */
const BREATH = { harmonic: 2, q: 1.1, seconds: 3 } as const

type StruckVoice = 'bell' | 'piano'
/** An instrument that is hit: its partials as [frequency ratio, level, length], and seconds until it is loudest. */
interface Struck { readonly partials: readonly (readonly [ratio: number, amount: number, share: number])[]; readonly level: number; readonly attack: number }
const STRUCK: Readonly<Record<StruckVoice, Struck>> = {
  bell: { partials: [[1, 1, 1], [2.76, 0.3, 0.45], [5.4, 0.12, 0.2], [2.003, 0.25, 0.8]], level: 0.1, attack: 0.004 },
  piano: { partials: [[1, 1, 1], [2, 0.42, 0.7], [3, 0.16, 0.5], [4.01, 0.07, 0.35]], level: 0.2, attack: 0.012 },
}

type SampledVoice = 'harp' | 'kalimba' | 'pluck'
/** An instrument that is plucked: finished samples, made once for every note that it plays. */
interface Sampled { readonly level: number; readonly render: (f: number, random: Random) => Float32Array<ArrayBuffer> }
const SAMPLED: Readonly<Record<SampledVoice, Sampled>> = {
  harp: { level: 0.3, render: (f, random) => stringSamples(f, STRINGS.harp, random) },
  kalimba: { level: 0.2, render: tineSamples },
  pluck: { level: 0.3, render: (f, random) => stringSamples(f, STRINGS.pluck, random) },
}
const isPlucked = (voice: Voice): voice is SampledVoice => voice in SAMPLED
const nameOf = (voice: SampledVoice, midi: number): string => `${voice} ${midi}`
/** So many plucked notes are remembered, at most 400 kB each. A piece has hardly more, and whoever walks on through all keys would fill the memory of a phone. */
const KEPT = 32

/** Something that plays, and when it is over by itself, seconds of the audio clock. */
export interface Sounding { readonly source: AudioScheduledSourceNode; readonly until: number }

/** Plays single notes. Everything is synthesised: no recordings, no licences. */
export class Instruments {
  private readonly samples = new Map<string, AudioBuffer>()
  private readonly waves = new Map<string, PeriodicWave>()
  private breath: AudioBuffer | null = null

  constructor(private readonly context: BaseAudioContext, private readonly random: Random) {}

  /** Plays a note at a time of the audio clock. `brightness` is that of the piece, hertz. */
  play(note: Note, at: number, brightness: number, seats: Seats): readonly Sounding[] {
    const { voice } = note
    const [home, around] = SITS[voice]
    const seat = seats[clamp(home + Math.round((this.random() * 2 - 1) * around), 0, seats.length - 1)]!
    switch (voice) {
      case 'bell': case 'piano': return this.strike(note, at, STRUCK[voice], seat)
      case 'harp': case 'kalimba': case 'pluck': return this.pluck(note, at, voice, seat)
      default: return this.hold(note, at, HELD[voice], brightness, seat)
    }
  }

  /** Makes one of the plucked notes that will be needed, if there is one that nobody has played yet. */
  prepare(notes: readonly Note[]): void {
    for (const { voice, midi } of notes) if (isPlucked(voice) && !this.samples.has(nameOf(voice, midi))) {
      this.plucked(voice, midi)
      return
    }
  }

  private hold({ midi, duration, velocity }: Note, at: number, held: Held, brightness: number, seat: AudioNode): readonly Sounding[] {
    const { context, random } = this
    const [f, gain, end] = [hertz(midi), context.createGain(), at + duration]
    const [attack, release] = [clamp(duration / 3, ...held.attack), clamp(duration / 3, ...held.release)]
    const isTune = duration < CHORD
    const level = held.level * velocity * (isTune ? held.tune ?? 1 : 1)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + attack)
    gain.gain.setValueAtTime(level, Math.max(at + attack, end - Math.min(0.5, release / 2)))
    gain.gain.linearRampToValueAtTime(0, end + release)
    gain.connect(seat)
    const into = held.cutoff ? this.filter(at, end, release, 'hertz' in held.cutoff ? held.cutoff.hertz : held.cutoff.share * brightness, gain) : gain
    const until = end + release + 0.1
    const voices = held.waves.map((wave, n) => {
      const osc = context.createOscillator()
      this.shape(osc, wave, midi)
      osc.frequency.value = f
      osc.detune.value = (n - (held.waves.length - 1) / 2) * held.spread + (random() - 0.5) * 3
      osc.connect(into)
      return osc
    })
    const others = [
      ...(held.vibrato && isTune ? [this.tremble(voices, at + attack + duration * VIBRATO.after, held.vibrato)] : []),
      ...(held.breath ? [this.breathe(f, held.breath, gain)] : []),
    ]
    return [...voices, ...others].map((source) => {
      source.start(at)
      source.stop(until)
      return { source, until }
    })
  }

  /** The note opens until its middle and gets darker toward its end. */
  private filter(at: number, end: number, release: number, cutoff: number, into: AudioNode): AudioNode {
    const filter = this.context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = 0.4
    filter.frequency.setValueAtTime(cutoff * 0.55, at)
    filter.frequency.linearRampToValueAtTime(cutoff, (at + end) / 2)
    filter.frequency.linearRampToValueAtTime(cutoff * 0.5, end + release)
    filter.connect(into)
    return filter
  }

  private shape(osc: OscillatorNode, wave: Wave, midi: number): void {
    if (wave === 'sine' || wave === 'triangle' || wave === 'sawtooth') osc.type = wave
    else if (wave === 'vowel') osc.setPeriodicWave(this.wave(`${wave} ${midi}`, () => vowelAt(hertz(midi))))
    else osc.setPeriodicWave(this.wave(wave, () => (wave === 'flute' ? FLUTE : REED)))
  }

  private wave(key: string, harmonics: () => Harmonics): PeriodicWave {
    const known = this.waves.get(key)
    if (known) return known
    const sines = Float32Array.from([0, ...harmonics()])
    const wave = this.context.createPeriodicWave(new Float32Array(sines.length), sines)
    this.waves.set(key, wave)
    return wave
  }

  private tremble(voices: readonly OscillatorNode[], from: number, cents: number): AudioScheduledSourceNode {
    const [slow, depth] = [this.context.createOscillator(), this.context.createGain()]
    slow.frequency.value = between(this.random, ...VIBRATO.hertz)
    depth.gain.setValueAtTime(0, from)
    depth.gain.linearRampToValueAtTime(cents, from + 0.8)
    slow.connect(depth)
    for (const { detune } of voices) depth.connect(detune)
    return slow
  }

  private breathe(f: number, amount: number, into: AudioNode): AudioScheduledSourceNode {
    const { context } = this
    const [source, filter, gain] = [context.createBufferSource(), context.createBiquadFilter(), context.createGain()]
    this.breath ??= this.bufferOf(noiseOf(context.sampleRate * BREATH.seconds, this.random))
    source.buffer = this.breath
    source.loop = true
    // No two notes breathe alike.
    source.playbackRate.value = between(this.random, 0.9, 1.1)
    filter.type = 'bandpass'
    filter.frequency.value = f * BREATH.harmonic
    filter.Q.value = BREATH.q
    gain.gain.value = amount
    source.connect(filter).connect(gain).connect(into)
    return source
  }

  private strike({ midi, duration, velocity }: Note, at: number, { partials, level, attack }: Struck, seat: AudioNode): readonly Sounding[] {
    const { context } = this
    const [f, sum] = [hertz(midi), context.createGain()]
    sum.gain.value = level
    sum.connect(seat)
    const length = duration * (1.6 - Math.min(0.9, f / 1800))
    return partials.map(([ratio, amount, share]) => {
      const [source, gain] = [context.createOscillator(), context.createGain()]
      const rings = Math.max(0.3, length * share)
      source.frequency.value = f * ratio
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(amount * velocity * (ratio > 1 ? velocity + 0.3 : 1), at + attack)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + rings)
      source.connect(gain).connect(sum)
      source.start(at)
      source.stop(at + rings + 0.05)
      return { source, until: at + rings + 0.05 }
    })
  }

  private pluck({ midi, velocity }: Note, at: number, voice: SampledVoice, seat: AudioNode): readonly Sounding[] {
    const [source, gain, buffer] = [this.context.createBufferSource(), this.context.createGain(), this.plucked(voice, midi)]
    source.buffer = buffer
    gain.gain.value = velocity * SAMPLED[voice].level
    source.connect(gain).connect(seat)
    source.start(at)
    return [{ source, until: at + buffer.duration }]
  }

  /** The samples of a note. Those that were played last are at the end of the map, and the first ones are forgotten. */
  private plucked(voice: SampledVoice, midi: number): AudioBuffer {
    const name = nameOf(voice, midi)
    const buffer = this.samples.get(name) ?? this.bufferOf(SAMPLED[voice].render(hertz(midi), this.random), PLUCK_RATE)
    this.samples.delete(name)
    this.samples.set(name, buffer)
    for (const oldest of [...this.samples.keys()].slice(0, -KEPT)) this.samples.delete(oldest)
    return buffer
  }

  private bufferOf(samples: Float32Array<ArrayBuffer>, rate = this.context.sampleRate): AudioBuffer {
    const buffer = this.context.createBuffer(1, samples.length, rate)
    buffer.copyToChannel(samples, 0)
    return buffer
  }
}
