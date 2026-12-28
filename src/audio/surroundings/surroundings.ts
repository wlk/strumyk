import { playFrom, type Listener } from '../fromAfar'
import type { Around } from './around'
import { FOLEY, FOLEY_RATE, type FoleyName } from './foley'
import { Gusts } from './gusts'
import { HAPPENINGS, Happenings, type Happened, type Happening } from './happenings'
import { LOOPS } from './loops'
import { MURMURS, type LoopName, type Murmur, type MurmurName } from './murmurs'

/** Everything here changes slowly: looking so often is enough, seconds. */
const LOOK_EVERY = 0.1
/** Seconds in which a murmur follows what is around, its loudness and its pitch. */
const FOLLOWS = { level: 0.25, hertz: 0.4 } as const
/** A murmur softer than this is not played, and stops when it has been so soft for so many seconds. */
const UNHEARD = { level: 0.0008, seconds: 3 } as const
/** Never more than so many short sounds at once. */
const MOST = 8
/** Sounds that are kept of each kind. The first ones are new, later they return in another order. */
const VARIANTS = 5

const NAMES = Object.keys(MURMURS) as readonly MurmurName[]

interface Playing { readonly source: AudioBufferSourceNode; readonly filter: BiquadFilterNode; readonly gain: GainNode; /** When it was last to be heard, seconds. */ readonly heard: number }

/** What is heard all the time around the walker, and what happens there now and then. */
export class Surroundings {
  private readonly gusts = new Gusts(Math.random)
  private readonly happenings = new Happenings(Math.random)
  private readonly loops = new Map<LoopName, AudioBuffer>()
  private readonly sounds = new Map<FoleyName, readonly AudioBuffer[]>()
  private readonly playing = new Map<MurmurName, Playing>()
  /** When the short sounds are over that still play. */
  private ends: readonly number[] = []
  private looked = 0
  /** When the last murmur began. Never two at once: what they are made of may have to be made first, which takes some milliseconds. */
  private began = -1

  /** Murmurs play into one node, single sounds into the other. */
  constructor(private readonly context: BaseAudioContext, private readonly murmurs: AudioNode, private readonly singles: AudioNode) {}

  /** Call often. Nothing plays while it is `silent`. `reach`: so many times as far as usual single sounds are heard. */
  update(here: Omit<Around, 'gust'>, listener: Listener, silent: boolean, reach = 1): void {
    const now = this.context.currentTime
    const seconds = now - this.looked
    if (seconds < LOOK_EVERY) return
    this.looked = now
    const around = { ...here, gust: this.gusts.update(Math.min(1, seconds), here.env.wind) }
    for (const name of NAMES) this.murmur(name, MURMURS[name], silent ? 0 : MURMURS[name].level(around), around)
    if (silent) return
    this.ends = this.ends.filter((end) => end > now)
    for (const happened of this.happenings.next(seconds, around)) if (this.ends.length < MOST) this.ends = [...this.ends, this.happen(happened, listener, reach)]
  }

  private murmur(name: MurmurName, murmur: Murmur, level: number, around: Around): void {
    const now = this.context.currentTime
    const isHeard = level > UNHEARD.level
    const known = this.playing.get(name)
    if (!known && (!isHeard || this.began === now)) return
    if (known && !isHeard && now > known.heard + UNHEARD.seconds) {
      known.source.stop()
      known.gain.disconnect()
      this.playing.delete(name)
      return
    }
    const playing = { ...(known ?? this.begin(murmur, murmur.hertz(around))), heard: isHeard ? now : known!.heard }
    playing.gain.gain.setTargetAtTime(isHeard ? level : 0, now, FOLLOWS.level)
    playing.filter.frequency.setTargetAtTime(murmur.hertz(around), now, FOLLOWS.hertz)
    this.playing.set(name, playing)
  }

  private begin({ made, filter: type, q }: Murmur, hertz: number): Omit<Playing, 'heard'> {
    const { context } = this
    this.began = context.currentTime
    const [source, filter, gain] = [context.createBufferSource(), context.createBiquadFilter(), context.createGain()]
    source.buffer = this.loop(made)
    source.loop = true
    // Murmurs that are made of the same loop must not run in step.
    source.playbackRate.value = 0.92 + Math.random() * 0.16
    filter.type = type
    filter.frequency.value = hertz
    filter.Q.value = q
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(this.murmurs)
    source.start(0, Math.random() * source.buffer.duration)
    return { source, filter, gain }
  }

  private happen({ name, distance, angle }: Happened, { yaw }: Listener, reach: number): number {
    const { sound, loudness, passes }: Happening = HAPPENINGS[name]
    return playFrom(this.context, this.soundOf(sound), { distance: distance / reach, angle, loudness, passes }, yaw, this.singles)
  }

  private loop(name: LoopName): AudioBuffer {
    const known = this.loops.get(name)
    if (known) return known
    const { rate, make } = LOOPS[name]
    const buffer = this.bufferOf(make(Math.random), rate)
    this.loops.set(name, buffer)
    return buffer
  }

  private soundOf(name: FoleyName): AudioBuffer {
    const known = this.sounds.get(name) ?? []
    if (known.length >= VARIANTS) return known[Math.floor(Math.random() * known.length)]!
    const fresh = this.bufferOf(FOLEY[name](Math.random), FOLEY_RATE)
    this.sounds.set(name, [...known, fresh])
    return fresh
  }

  private bufferOf(samples: Float32Array<ArrayBuffer>, rate: number): AudioBuffer {
    const buffer = this.context.createBuffer(1, samples.length, rate)
    buffer.copyToChannel(samples, 0)
    return buffer
  }
}
