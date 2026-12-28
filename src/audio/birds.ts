import type { Choir, Voice } from '../config/fauna'
import { Concert } from './concert'
import { rateOf, renderSong, songOf } from './birdsong'

/** How loud a voice is one metre away. */
const LOUDNESS: Readonly<Record<Voice, number>> = {
  greatTit: 0.05, chaffinch: 0.06, chiffchaff: 0.045, blackbird: 0.075, robin: 0.045, cuckoo: 0.11, woodPigeon: 0.13, oriole: 0.09, drumming: 0.13, bullfinch: 0.05,
  raven: 0.12, jay: 0.1, crane: 0.17, goose: 0.15, buzzard: 0.09, mallard: 0.09, grasshopper: 0.012, boar: 0.12,
}
/** From here on a voice gets softer, metres. */
const FULL = 7
/** Air and leaves take the high notes away: hertz that are left, times metres. */
const DULL = 190_000
const HIGHEST = 11_000
/** How far to one side a voice may be, 0..1: with headphones, nothing comes from one ear only. */
const WIDTH = 0.8
/** Songs that are kept for each voice. The first ones are new, later they return in another order. */
const VARIANTS = 4

export interface Listener { readonly x: number; readonly z: number; /** Looks along -z turned left by this angle, radians. */ readonly yaw: number }

/** Voices of birds and other animals, from the forest around or from one that is to be seen. */
export class Birds {
  private readonly concert = new Concert(Math.random)
  private readonly songs = new Map<Voice, readonly AudioBuffer[]>()
  private reach = 1

  constructor(private readonly context: AudioContext, private readonly destination: AudioNode) {}

  /** Lets the choir sing. `reach`: so many times as far as usual the listener hears them, and every animal that calls. */
  update(choir: Choir, { yaw }: Listener, reach: number): void {
    this.reach = reach
    const song = this.concert.next(this.context.currentTime, choir)
    if (song) this.play(song.voice, song.distance, song.angle, yaw)
  }

  /** An animal at a place in the world calls. */
  call(voice: Voice, at: { readonly x: number; readonly z: number }, { x, z, yaw }: Listener): void {
    this.play(voice, Math.hypot(at.x - x, at.z - z), Math.atan2(at.z - z, at.x - x), yaw)
  }

  /** `angle` from +x to +z. */
  private play(voice: Voice, metres: number, angle: number, yaw: number): void {
    const { context } = this
    const distance = metres / this.reach
    const [source, filter, gain, side] = [context.createBufferSource(), context.createBiquadFilter(), context.createGain(), context.createStereoPanner()]
    source.buffer = this.songFor(voice)
    filter.type = 'lowpass'
    filter.frequency.value = Math.min(HIGHEST, DULL / Math.max(1, distance))
    filter.Q.value = 0.4
    gain.gain.value = LOUDNESS[voice] / Math.max(1, distance / FULL)
    // The right hand of somebody who looks along (-sin yaw, -cos yaw) points to (cos yaw, -sin yaw).
    side.pan.value = WIDTH * (Math.cos(angle) * Math.cos(yaw) - Math.sin(angle) * Math.sin(yaw))
    source.connect(filter).connect(gain).connect(side).connect(this.destination)
    source.start()
  }

  private songFor(voice: Voice): AudioBuffer {
    const known = this.songs.get(voice) ?? []
    if (known.length >= VARIANTS) return known[Math.floor(Math.random() * known.length)]!
    const samples = renderSong(songOf(voice, Math.random), Math.random, rateOf(voice))
    const buffer = this.context.createBuffer(1, samples.length, rateOf(voice))
    buffer.copyToChannel(samples, 0)
    this.songs.set(voice, [...known, buffer])
    return buffer
  }
}
