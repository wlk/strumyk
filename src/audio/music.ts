import { createRandom } from '../core/random'
import { composeBar, MOODS, type MoodName, type Note } from './score'

const LOOKAHEAD = 1.2
const CROSSFADE = 5
/** Smaller changes than `least` are not worth it, and nobody should notice when it happens. */
const BACK = { least: 0.01, seconds: 1.5 } as const
const hertz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12)

/** Plays the endless score. Everything is synthesised: no recordings, no licences. */
export class MusicPlayer {
  private readonly output: GainNode
  /** Behind the volume: how far the music stands back, whatever the player has set. */
  private readonly behind: GainNode
  private readonly reverb: ConvolverNode
  private readonly random = createRandom(Date.now() & 0xffff)
  private readonly plucks = new Map<number, AudioBuffer>()
  private bus: { readonly dry: GainNode; readonly wet: GainNode } | null = null
  private mood: MoodName | null = null
  private silent = false
  private share = 1
  private nextBar = 0
  private bar = 0

  constructor(private readonly context: AudioContext, destination: AudioNode) {
    this.output = context.createGain()
    this.output.gain.value = 0
    this.behind = context.createGain()
    this.output.connect(this.behind).connect(destination)
    this.reverb = context.createConvolver()
    this.reverb.buffer = this.makeSpace(6)
    this.reverb.connect(this.output)
  }

  get currentMood(): MoodName | null { return this.mood }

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

  /** Change the mood: the old one rings out while the new one comes in. */
  play(mood: MoodName): void {
    if (mood === this.mood) return
    const now = this.context.currentTime
    const old = this.bus
    if (old) {
      for (const g of [old.dry, old.wet]) g.gain.setTargetAtTime(0, now, CROSSFADE / 3)
      setTimeout(() => { old.dry.disconnect(); old.wet.disconnect() }, (CROSSFADE + 14) * 1000)
    }
    const space = MOODS[mood].space
    const [dry, wet] = [this.context.createGain(), this.context.createGain()]
    for (const [g, level] of [[dry, 1 - space * 0.55], [wet, space]] as const) {
      g.gain.setValueAtTime(0, now)
      g.gain.linearRampToValueAtTime(level, now + (old ? CROSSFADE : 1.5))
    }
    dry.connect(this.output)
    wet.connect(this.reverb)
    this.bus = { dry, wet }
    this.mood = mood
    this.bar = 0
    this.nextBar = now + (old ? 1.5 : 0.3)
  }

  /** Call often: writes the next bar shortly before it is due. */
  update(): void {
    if (!this.mood || !this.bus || this.silent) return
    const now = this.context.currentTime
    if (this.nextBar < now - 1) this.nextBar = now + 0.1 // the tab was asleep or the music switched off
    if (this.nextBar > now + LOOKAHEAD) return
    const mood = MOODS[this.mood]
    for (const note of composeBar(mood, this.bar, this.random)) this.sound(note, this.nextBar + note.start, mood.brightness)
    this.nextBar += mood.barSeconds
    this.bar++
  }

  private sound(note: Note, at: number, brightness: number): void {
    const f = hertz(note.midi)
    switch (note.voice) {
      case 'pad': return this.sustain(note, at, f, { types: ['sawtooth', 'sawtooth', 'triangle'], spread: 7, cutoff: brightness, attack: 3.2, release: 4, level: 0.05 })
      case 'drone': return this.sustain(note, at, f, { types: ['sine', 'triangle', 'sine'], spread: 4, cutoff: 260, attack: 4.5, release: 5, level: 0.13 })
      case 'horn': return this.sustain(note, at, f, { types: ['sawtooth', 'triangle'], spread: 3, cutoff: 420, attack: 2, release: 3, level: 0.09 })
      case 'piano': return this.struck(note, at, f, [[1, 1, 1], [2, 0.42, 0.7], [3, 0.16, 0.5], [4.01, 0.07, 0.35]], 0.2, 0.012)
      case 'bell': return this.struck(note, at, f, [[1, 1, 1], [2.76, 0.3, 0.45], [5.4, 0.12, 0.2], [2.003, 0.25, 0.8]], 0.075, 0.004)
      case 'pluck': return this.pluck(note, at)
    }
  }

  private route(node: AudioNode, pan: number): void {
    const panner = this.context.createStereoPanner()
    panner.pan.value = pan
    node.connect(panner)
    panner.connect(this.bus!.dry)
    panner.connect(this.bus!.wet)
  }

  private sustain(note: Note, at: number, f: number, v: {
    readonly types: readonly OscillatorType[]; readonly spread: number; readonly cutoff: number
    readonly attack: number; readonly release: number; readonly level: number
  }): void {
    const { context } = this
    const [filter, gain] = [context.createBiquadFilter(), context.createGain()]
    const end = at + note.duration
    filter.type = 'lowpass'
    filter.Q.value = 0.4
    filter.frequency.setValueAtTime(v.cutoff * 0.55, at)
    filter.frequency.linearRampToValueAtTime(v.cutoff, at + note.duration * 0.5)
    filter.frequency.linearRampToValueAtTime(v.cutoff * 0.5, end + v.release)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(v.level * note.velocity, at + v.attack)
    gain.gain.setValueAtTime(v.level * note.velocity, Math.max(at + v.attack, end - 0.5))
    gain.gain.linearRampToValueAtTime(0, end + v.release)
    v.types.forEach((type, i) => {
      const osc = context.createOscillator()
      osc.type = type
      osc.frequency.value = f
      osc.detune.value = (i - (v.types.length - 1) / 2) * v.spread + (this.random() - 0.5) * 3
      osc.connect(filter)
      osc.start(at)
      osc.stop(end + v.release + 0.1)
    })
    filter.connect(gain)
    this.route(gain, (this.random() - 0.5) * 0.9)
  }

  /** Sum of decaying partials: [frequency ratio, level, length]. */
  private struck(note: Note, at: number, f: number, partials: readonly (readonly [number, number, number])[], level: number, attack: number): void {
    const { context } = this
    const sum = context.createGain()
    sum.gain.value = level
    const length = note.duration * (1.6 - Math.min(0.9, f / 1800))
    for (const [ratio, amount, share] of partials) {
      const [osc, gain] = [context.createOscillator(), context.createGain()]
      osc.frequency.value = f * ratio
      const peak = amount * note.velocity * (ratio > 1 ? note.velocity + 0.3 : 1)
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(peak, at + attack)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.3, length * share))
      osc.connect(gain)
      gain.connect(sum)
      osc.start(at)
      osc.stop(at + Math.max(0.35, length * share) + 0.05)
    }
    this.route(sum, (this.random() - 0.5) * 0.7)
  }

  private pluck(note: Note, at: number): void {
    const source = this.context.createBufferSource()
    source.buffer = this.pluckBuffer(note.midi)
    const gain = this.context.createGain()
    gain.gain.value = note.velocity * 0.3
    source.connect(gain)
    source.start(at)
    this.route(gain, (this.random() - 0.5) * 0.8)
  }

  /** Karplus-Strong string, computed once per pitch. */
  private pluckBuffer(midi: number): AudioBuffer {
    const known = this.plucks.get(midi)
    if (known) return known
    const rate = this.context.sampleRate
    const buffer = this.context.createBuffer(1, Math.floor(rate * 3), rate)
    const data = buffer.getChannelData(0)
    const period = Math.max(2, Math.round(rate / hertz(midi)))
    let last = 0
    const string = Float32Array.from({ length: period }, () => (last = last * 0.55 + (this.random() * 2 - 1) * 0.45))
    for (let i = 0; i < data.length; i++) {
      const p = i % period
      const value = string[p]!
      data[i] = value * Math.min(1, (data.length - i) / (rate * 0.4))
      string[p] = (value + string[(p + 1) % period]!) * 0.498
    }
    this.plucks.set(midi, buffer)
    return buffer
  }

  private makeSpace(seconds: number): AudioBuffer {
    const rate = this.context.sampleRate
    const buffer = this.context.createBuffer(2, Math.floor(rate * seconds), rate)
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel)
      let low = 0
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length
        // High notes die first, as in open woodland.
        const smooth = 0.25 + 0.7 * t
        low = low * smooth + (this.random() * 2 - 1) * (1 - smooth)
        data[i] = low * (1 - t) ** 3.2 * Math.min(1, i / (rate * 0.03)) * 0.9
      }
    }
    return buffer
  }
}
