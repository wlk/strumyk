import type { EnvironmentState } from '../config/environment'
import type { Choir, Voice } from '../config/fauna'
import { refilled } from '../core/allowance'
import { clamp01, lerp } from '../core/math'
import type { SoilAction } from '../game/gear'
import type { StepSurface } from '../game/simulation'
import type { Pace } from '../player/player'
import type { Act } from '../sim/fauna/stirring'
import type { Drop } from '../sim/spatter'
import { Birds } from './birds'
import type { Listener } from './fromAfar'
import { noiseGrain, toneGrain, type Tone } from './grains'
import { GROUND_STEPS, isGround } from './groundSteps'
import { hearingOf } from './hearing'
import type { Around } from './surroundings/around'
import { Echo } from './surroundings/echo'
import { Surroundings } from './surroundings/surroundings'

export type Knock = 'wood' | 'ground' | 'stone'

/**
 * Short sounds that may begin: so many a second, and `most` saved up. Ten rocks into the stream at once stay below
 * that. More come only from another player who tells of what no walker does, and thousands of sounds at once hold
 * up the picture: those are left out.
 */
const SOUNDS = { perSecond: 150, most: 300 } as const

/** Bubbles are written ahead of time, so an uneven picture does not make the stream stutter. */
const LOOKAHEAD = 0.3
const VARIANTS = 4
/** Noises are kept to be played again. Without steps in their length (seconds) no two were alike, and an hour in the leaves filled hundreds of megabytes. */
const GRAIN_STEP = 0.005
const STEP_LEVEL: Readonly<Record<Pace, number>> = { quiet: 0.45, walk: 1, run: 1.35 }
/** Steps of others get quieter with every metre. What is as quiet as `UNHEARD`, steps or kicks into leaves, nobody hears. */
const STEP_FADE = 0.3
const UNHEARD = 0.05
/**
 * Drops that somebody brushes off twigs: the share that is heard, their levels, their tones, hertz, and how long they fall,
 * seconds. More would sound like rain, and there is a limit for all short sounds together.
 */
const PATTER = { heard: 0.22, level: [0.012, 0.055], tick: [1500, 4500], falls: [0.12, 0.6] } as const
/**
 * Twigs that somebody goes through: leaves rush softly, bare wood ticks. `often` to a metre along a twig, but at `most` this
 * share of the steps of the simulation begins one: a hedge is dense, not loud. Tones in hertz, lengths in seconds.
 */
const BRUSH = {
  leaves: { often: 3, hertz: [2100, 4600], q: 0.5, seconds: [0.12, 0.22], level: [0.012, 0.04], attack: 0.05 },
  twigs: { often: 2.4, hertz: [1300, 3100], q: 2.6, seconds: [0.02, 0.05], level: [0.018, 0.06], attack: 0.002 },
  most: 0.3,
} as const
/** Leaves of this depth rustle as loudly as they can, metres. */
const LOUD_LEAVES = 0.12
/**
 * A splash. Things between the sizes `small` and `big` (metres) sound from bright to hollow: the slap on the water
 * (hertz and seconds), and the air that went under and closes (`gulp`, hertz). Of the drops that come down again
 * at most `patter` are heard, each at its moment: a short rising note on the water, a tick on the bank.
 */
const SPLASH = {
  small: 0.05, big: 0.25, slap: [1100, 520], long: [0.35, 0.6], gulp: [300, 110], hollow: 0.1, patter: 18,
  plip: [2300, 900], fat: 0.008, tick: [2400, 4600],
} as const

/**
 * A frog that leaps into the water: a small soft slap (hertz), and the air it took along, which closes behind it with a
 * round note that rises. A second, smaller bubble follows it. `loud` makes a full sound of the strength of a slow frog.
 */
const PLOP = { loud: 9, slap: 760, note: [250, 640], second: [430, 940], after: 0.045 } as const
/**
 * A boot on ice that carries. The plate over the water answers with a dull, hollow knock (hertz), lower under a
 * heavier step. The rime on it crunches, and now and then (`creaks`, share of the steps) the sole turns on it and it creaks.
 */
const ICE_STEP = { thud: [170, 250], knock: [300, 430], crunch: [2300, 3500], creak: [900, 1500], creaks: 0.3 } as const
/**
 * A boot in deep mud: the sole squashes it aside with a wet, dull rush (hertz), air bubbles up beside it, and when the boot
 * comes out again after so many seconds, the mud lets go of it with a smack that rises as the hole fills.
 */
const MUD_STEP = { squash: [330, 460], wet: [900, 1400], bubbles: 3, after: [0.24, 0.32], smack: [260, 620] } as const
/**
 * Ice that is hit. Only a blow of at least `knock` is heard as one: below that it is the ice alone that cracks, as under
 * a boot. A crack is a tick (hertz), and the longer ones sing: a note that falls to `falls` of its pitch within `long` seconds.
 */
const ICE_CRACK = { knock: 0.3, tick: [2600, 6400], sings: [1700, 3100], falls: 0.5, long: [0.06, 0.13] } as const

/**
 * An animal moves something on the ground. Paws scrape (hertz and seconds), a snout pushes the soil up, and leaves rustle over it, those under a step
 * less. In water a foot makes a small splash. All of it is soft: one has to stand still to notice who is there.
 */
const STIR = { dig: { thud: 520, seconds: 0.09 }, root: { thud: 260, seconds: 0.3 }, soil: 0.13, grit: 0.045, rustles: { dig: 0.6, root: 0.9, peck: 0.8, step: 0.55 }, crackles: 2, splash: 0.06 } as const

export interface AmbienceState extends Pick<Around, 'land' | 'wetTrees' | 'insects' | 'sky' | 'onFoot'> {
  readonly env: EnvironmentState
  /** Distance to the water's edge and how fast the stream runs there. */
  readonly streamDistance: number
  readonly streamSpeed: number
  readonly choir: Choir
  readonly listener: Listener
  /** 0..1: how long they have been sitting still, see `hearing.ts`. */
  readonly stillness: number
}

const between = ([low, high]: readonly [number, number]): number => lerp(low, high, Math.random())

/** Forest sounds made from filtered noise and short tones. */
export class Ambience {
  private readonly output: GainNode
  /** Every single sound goes through here: rock walls throw it back. What murmurs all the time does not. */
  private readonly singles: GainNode
  private readonly echo: Echo
  private silent = false
  private readonly grains = new Map<string, readonly AudioBuffer[]>()
  private nextBubble = 0
  private readonly birds: Birds
  private readonly surroundings: Surroundings
  /** Short sounds that may still begin, and when that was counted, seconds of the audio clock. */
  private sounds = { left: SOUNDS.most as number, at: 0 }

  constructor(private readonly context: AudioContext, destination: AudioNode) {
    this.output = context.createGain()
    // A new gain is 1: switched off effects would be heard for a moment while they fade out.
    this.output.gain.value = 0
    this.output.connect(destination)
    this.singles = context.createGain()
    this.singles.connect(this.output)
    this.echo = new Echo(context, this.singles, this.output)
    this.birds = new Birds(context, this.singles)
    this.surroundings = new Surroundings(context, this.output, this.singles)
  }

  get level(): number { return this.output.gain.value }

  setVolume(volume: number): void {
    this.silent = volume === 0
    this.output.gain.setTargetAtTime(volume * volume, this.context.currentTime, 0.2)
  }

  update({ streamDistance, streamSpeed: speed, choir, listener, stillness, ...here }: AmbienceState): void {
    const now = this.context.currentTime
    const hearing = hearingOf(stillness)
    const near = 1 / (1 + Math.max(0, streamDistance) ** 1.5 * 0.35 * hearing.near)
    // Ice muffles the stream.
    const lively = Math.min(1, 0.25 + speed * 1.1) * (1 - 0.6 * here.env.ice)
    this.surroundings.update({ ...here, near, speed, lively, crowns: hearing.crowns }, listener, this.silent, hearing.reach)
    this.echo.update(here.land.walls)
    this.nextBubble = Math.max(this.nextBubble, now)
    while (near > 0.08 && this.nextBubble < now + LOOKAHEAD) {
      this.bubble(near * lively * (0.2 + Math.random() * 0.8), this.nextBubble - now)
      this.nextBubble += 0.03 + Math.random() * 0.16 / lively
    }
    if (!this.silent) this.birds.update(choir, listener, hearing.reach)
  }

  /** Small rising tone: the sound of a closing air bubble. */
  private bubble(level: number, delay = 0): void {
    const f = 380 + Math.random() * 1100
    this.tone(f, f * (1.15 + Math.random() * 0.5), 0.03 + Math.random() * 0.06, level * 0.022, 'sine', delay)
  }

  /** An animal calls. */
  cry(voice: Voice, at: { readonly x: number; readonly z: number }, listener: Listener): void {
    if (!this.silent) this.birds.call(voice, at, listener)
  }

  /** Whether one more short sound may begin, which is then counted. */
  private mayBegin(): boolean {
    const now = this.context.currentTime
    const left = refilled(this.sounds.left, now - this.sounds.at, SOUNDS)
    this.sounds = { left: left >= 1 ? left - 1 : left, at: now }
    return left >= 1
  }

  private tone(from: number, to: number, seconds: number, level: number, shape: Tone['shape'], delay = 0): void {
    if (this.silent || !this.mayBegin()) return
    this.play(this.bufferOf(toneGrain(this.context.sampleRate, { from, to, seconds, shape })), level, delay)
  }

  private burst(type: BiquadFilterType, frequency: number, q: number, seconds: number, level: number, attack = 0.003, delay = 0): void {
    if (this.silent || !this.mayBegin()) return
    const filter = this.context.createBiquadFilter()
    filter.type = type
    filter.frequency.value = frequency
    filter.Q.value = q
    this.play(this.grain(seconds, attack), level, delay, filter)
  }

  /** Each sound is complete in itself: if it comes late, it is late and not cut. */
  private play(buffer: AudioBuffer, level: number, delay: number, filter?: BiquadFilterNode): void {
    const [source, gain] = [this.context.createBufferSource(), this.context.createGain()]
    source.buffer = buffer
    gain.gain.value = level
    ;(filter ? source.connect(filter) : source).connect(gain).connect(this.singles)
    source.start(delay > 0 ? this.context.currentTime + delay : 0)
  }

  /** A few variants of every length are enough: the filters make them different. */
  private grain(about: number, attack: number): AudioBuffer {
    const seconds = Math.max(1, Math.round(about / GRAIN_STEP)) * GRAIN_STEP
    const key = `${seconds}:${attack}`
    const known = this.grains.get(key) ?? []
    if (known.length === VARIANTS) return known[Math.floor(Math.random() * VARIANTS)]!
    const fresh = this.bufferOf(noiseGrain(this.context.sampleRate, seconds, attack, Math.random))
    this.grains.set(key, [...known, fresh])
    return fresh
  }

  private bufferOf(samples: Float32Array<ArrayBuffer>): AudioBuffer {
    const buffer = this.context.createBuffer(1, samples.length, this.context.sampleRate)
    buffer.copyToChannel(samples, 0)
    return buffer
  }

  /** `leaves` is how deep fallen leaves lie there, `distance` how far away the one who walks is, metres: 0 for the player's own steps. */
  step(surface: StepSurface, pace: Pace, leaves: number, distance = 0): void {
    const level = STEP_LEVEL[pace] / (1 + distance * STEP_FADE)
    if (level < UNHEARD) return
    if (surface === 'water') {
      this.burst('bandpass', 700 + Math.random() * 500, 0.8, 0.28, 0.16 * level, 0.02)
      this.bubble(3)
    } else if (surface === 'snow') {
      this.burst('bandpass', 1100, 0.7, 0.17, 0.09 * level, 0.03)
      this.burst('highpass', 3800, 0.5, 0.12, 0.022 * level, 0.03, 0.05)
    } else if (surface === 'wood') {
      this.tone(150 + Math.random() * 40, 120, 0.09, 0.09 * level, 'triangle')
      this.burst('bandpass', 900, 0.9, 0.07, 0.07 * level)
    } else if (surface === 'stone') {
      this.burst('bandpass', 1500 + Math.random() * 500, 1.2, 0.05, 0.1 * level)
      this.burst('lowpass', 260, 0.8, 0.08, 0.16 * level)
      this.burst('highpass', 3600, 0.5, 0.09, 0.02 * level, 0.01, 0.05)
    } else if (surface === 'ice') {
      const knock = lerp(...ICE_STEP.knock, Math.random())
      this.burst('lowpass', lerp(ICE_STEP.thud[1], ICE_STEP.thud[0], clamp01(level - 0.4)), 0.9, 0.11, 0.2 * level, 0.004)
      this.tone(knock, knock * 0.8, 0.07, 0.045 * level, 'sine')
      // First the heel, then the rest of the sole.
      this.burst('bandpass', lerp(...ICE_STEP.crunch, Math.random()), 0.7, 0.07, 0.05 * level, 0.006)
      this.burst('highpass', 4200, 0.5, 0.1, 0.016 * level, 0.02, 0.05 + Math.random() * 0.03)
      if (Math.random() < ICE_STEP.creaks) this.burst('bandpass', lerp(...ICE_STEP.creak, Math.random()), 7, 0.1 + Math.random() * 0.06, 0.05 * level, 0.03, 0.04 + Math.random() * 0.05)
    } else if (surface === 'mud') {
      this.burst('lowpass', lerp(...MUD_STEP.squash, Math.random()), 1.6, 0.2, 0.2 * level, 0.035)
      this.burst('bandpass', lerp(...MUD_STEP.wet, Math.random()), 1.4, 0.13, 0.05 * level, 0.03, 0.03)
      for (let n = 0; n < MUD_STEP.bubbles; n++) this.bubble(level * Math.random(), 0.05 + Math.random() * 0.15)
      const after = lerp(...MUD_STEP.after, Math.random())
      this.tone(...MUD_STEP.smack, 0.06, 0.05 * level, 'sine', after)
      this.burst('bandpass', lerp(...MUD_STEP.wet, Math.random()) * 1.3, 2.4, 0.05, 0.07 * level, 0.008, after)
    } else if (isGround(surface)) {
      for (const { filter, hertz, q, seconds, level: loud, attack, delay } of GROUND_STEPS[surface]) this.burst(filter, lerp(...hertz, Math.random()), q, seconds, loud * level, attack, delay)
    } else {
      this.burst('highpass', 1900 + Math.random() * 900, 0.4, 0.16, 0.05 * level, 0.012)
      this.burst('bandpass', 420, 0.8, 0.1, 0.06 * level)
      this.burst('highpass', 3000, 0.4, 0.09, 0.03 * level, 0.01, 0.06 + Math.random() * 0.05)
      this.rustling(Math.min(1, leaves / LOUD_LEAVES) * level * 0.55, 0.3)
    }
  }

  /** A boot sweeps through fallen leaves, and they come down again. */
  leaves(depth: number, distance: number): void {
    const level = (0.35 + 0.65 * Math.min(1, depth / LOUD_LEAVES)) / (1 + distance * 0.13)
    if (level < UNHEARD) return
    this.burst('bandpass', 1300 + Math.random() * 400, 0.4, 0.3, 0.13 * level, 0.05)
    this.rustling(level, 0.34)
    this.rustling(level * 0.4, 0.75, 0.3)
  }

  /** An animal digs, turns the soil over, looks below the leaves or steps on them. `strength` 0..1, `leaves` how deep they lie there and `distance`, metres. */
  stir(act: Act, strength: number, leaves: number, isWet: boolean, distance: number): void {
    const level = strength / (1 + distance * 0.13)
    if (level < UNHEARD) return
    if (isWet) {
      this.burst('bandpass', 700 + Math.random() * 500, 0.8, 0.2, STIR.splash * level, 0.02)
      this.bubble(2 * level)
      return
    }
    if (act === 'dig' || act === 'root') {
      const { thud, seconds } = STIR[act]
      this.burst('lowpass', thud * (0.85 + Math.random() * 0.3), 0.8, seconds, STIR.soil * level, seconds * 0.3)
      this.burst('bandpass', 1500 + Math.random() * 900, 0.8, seconds * 1.2, STIR.grit * level, seconds * 0.3)
    }
    this.rustling(Math.min(1, leaves / LOUD_LEAVES) * level * STIR.rustles[act], 0.24, 0, STIR.crackles)
  }

  /** Dry leaves that rub against each other: a soft rush, and many small crackles in it. */
  private rustling(level: number, seconds: number, delay = 0, crackles = 4): void {
    if (level < 0.03) return
    this.burst('highpass', 2300 + Math.random() * 700, 0.4, seconds, 0.08 * level, seconds * 0.25, delay)
    for (let i = 0; i < crackles + 10 * level; i++) {
      this.burst('bandpass', 2400 + Math.random() * 3600, 1.6, 0.02 + Math.random() * 0.03, 0.09 * level * (0.3 + Math.random()), 0.002, delay + Math.random() * seconds)
    }
  }

  knock(kind: Knock, strength: number, distance: number): void {
    const level = Math.min(1, strength / 9) / (1 + distance * 0.13)
    if (level < 0.01) return
    if (kind === 'wood') {
      const f = 210 + Math.random() * 130
      this.tone(f, f * 0.85, 0.13, level * 0.42, 'triangle')
      this.tone(f * 2.7, f * 2.4, 0.05, level * 0.16, 'sine')
      this.burst('bandpass', 1300, 1.6, 0.05, level * 0.36)
    } else if (kind === 'stone') {
      this.tone(1700 + Math.random() * 700, 1500, 0.05, level * 0.12, 'triangle')
      this.burst('bandpass', 2600, 2, 0.05, level * 0.3)
    } else {
      this.burst('lowpass', 240, 0.8, 0.14, level * 0.6)
      this.burst('highpass', 2200, 0.4, 0.13, level * 0.08)
    }
  }

  /** Something goes into the water, and what it threw up comes down again. `strength` 0..1, `size` of the thing in metres. */
  splash(strength: number, size: number, distance: number, drops: readonly Drop[]): void {
    const level = Math.min(1, strength) / (1 + distance * 0.13)
    if (level < 0.01) return
    const big = clamp01((size - SPLASH.small) / (SPLASH.big - SPLASH.small))
    this.burst('lowpass', lerp(...SPLASH.slap, big), 0.6, lerp(...SPLASH.long, big), level * 0.6, 0.012)
    this.burst('highpass', 2200, 0.5, 0.32 + 0.3 * strength, level * 0.14, 0.03)
    for (let i = 0; i < 3 + 4 * strength; i++) this.tone(260 + Math.random() * 500, 700 + Math.random() * 500, 0.08, level * 0.08, 'sine', 0.05 + i * 0.05)
    // The hollow behind the thing closes at the moment the jet leaves it.
    const closes = Math.min(...drops.map(({ delay }) => (delay > SPLASH.hollow ? delay : Infinity)))
    if (Number.isFinite(closes)) {
      const gulp = lerp(...SPLASH.gulp, big) * (0.9 + Math.random() * 0.2)
      this.tone(gulp, gulp * 0.62, 0.17, level * 0.34, 'sine', closes)
    }
    const every = Math.max(1, Math.ceil(drops.length / SPLASH.patter))
    for (let n = Math.floor(Math.random() * every); n < drops.length; n += every) {
      const { delay, flight, radius, inWater } = drops[n]!
      const fat = clamp01(radius / SPLASH.fat)
      if (inWater) {
        const plip = lerp(...SPLASH.plip, fat) * (0.8 + Math.random() * 0.4)
        this.tone(plip, plip * 1.35, 0.03 + 0.03 * fat, level * (0.02 + 0.05 * fat), 'sine', delay + flight)
      } else this.burst('bandpass', lerp(SPLASH.tick[1], SPLASH.tick[0], fat), 1.4, 0.04, level * (0.05 + 0.1 * fat), 0.002, delay + flight)
    }
  }

  /** A frog leaps into the water. `strength` as for a splash, `distance` in metres. */
  plop(strength: number, distance: number): void {
    const level = Math.min(1, strength * PLOP.loud) / (1 + distance * 0.13)
    if (level < 0.02) return
    const tuned = 0.88 + Math.random() * 0.24
    this.burst('bandpass', PLOP.slap * tuned, 0.7, 0.12, level * 0.13, 0.01)
    this.tone(PLOP.note[0] * tuned, PLOP.note[1] * tuned, 0.085, level * 0.15, 'sine', PLOP.after)
    this.tone(PLOP.second[0] * tuned, PLOP.second[1] * tuned, 0.05, level * 0.04, 'sine', PLOP.after + 0.09 + Math.random() * 0.03)
    for (let n = 0; n < 3; n++) this.bubble(level * (0.6 + Math.random()), 0.2 + Math.random() * 0.35)
  }

  /** A rock that is pushed grinds over the ground: a dull rumble, and grit below it. One of these runs into the next. */
  scrape(strength: number, distance: number): void {
    const level = lerp(0.4, 1, strength) / (1 + distance * 0.13)
    if (level < UNHEARD) return
    this.burst('lowpass', lerp(260, 170, strength) + Math.random() * 40, 0.8, 0.42, 0.3 * level, 0.1)
    this.burst('bandpass', lerp(1100, 720, strength) + Math.random() * 260, 0.7, 0.34, 0.085 * level, 0.09)
    for (let i = 0; i < 5; i++) this.burst('bandpass', 1700 + Math.random() * 1900, 2.2, 0.03 + Math.random() * 0.03, 0.05 * level * Math.random(), 0.004, Math.random() * 0.3)
  }

  /**
   * Soil that is dug, thrown down or thrown at wood, where it slaps like wet clay. What falls off by itself is only a patter.
   * `distance` in metres: walls also come down when nobody is near.
   */
  soil(action: SoilAction, distance = 0): void {
    if (action === 'daub') {
      this.burst('lowpass', 560, 0.9, 0.12, 0.5, 0.004)
      this.burst('bandpass', 950, 1.1, 0.16, 0.16, 0.01, 0.015)
      return
    }
    if (action === 'crumble') {
      const level = 1 / (1 + distance * 0.2)
      for (let i = 0; i < 6; i++) this.burst('lowpass', 300 + Math.random() * 420, 0.7, 0.14, level * 0.22, 0.008, i * 0.05 + Math.random() * 0.05)
      return
    }
    if (action !== 'heap') {
      this.burst('bandpass', 1900, 0.7, 0.2, 0.17, 0.05)
      this.burst('highpass', 4200, 0.6, 0.12, 0.05, 0.02, 0.02)
      this.burst('lowpass', 210, 0.8, 0.2, 0.42, 0.02, 0.05)
    } else {
      this.burst('lowpass', 420, 0.6, 0.3, 0.42, 0.04)
      this.burst('bandpass', 1400, 0.5, 0.45, 0.1, 0.06, 0.04)
    }
  }

  /**
   * Ice that is hit or gives under a boot: the knock of a hard blow, cracks that run through it, and pieces of it knocking
   * together where it gives way. `strength` 0..1: thin ice under a step only crackles, a kick is heard across the stream.
   */
  ice(strength: number, opened: boolean, distance: number): void {
    const level = strength / (1 + distance * 0.13)
    if (level < 0.02) return
    if (strength >= ICE_CRACK.knock) {
      const f = 620 + Math.random() * 260
      this.tone(f, f * 0.55, 0.11, level * 0.2, 'triangle')
      this.burst('bandpass', 2300 + Math.random() * 900, 1.4, 0.07, level * 0.5, 0.001)
      this.burst('highpass', 5200, 0.7, 0.16, level * 0.14, 0.002, 0.012)
    }
    const cracks = Math.round(2 + 5 * strength) + (opened ? 5 : 0)
    for (let i = 0; i < cracks; i++) {
      // The first one at once, the others run after it.
      const delay = i === 0 ? 0 : 0.02 + Math.random() ** 2 * (0.2 + 0.25 * strength)
      this.burst('bandpass', lerp(...ICE_CRACK.tick, Math.random()), 5, 0.02 + Math.random() * 0.02, level * (0.12 + Math.random() * 0.22), 0.001, delay)
      if (Math.random() > 0.3 + 0.4 * strength) continue
      const sings = lerp(...ICE_CRACK.sings, Math.random())
      this.tone(sings, sings * ICE_CRACK.falls, lerp(...ICE_CRACK.long, Math.random()), level * 0.045, 'sine', delay)
    }
    if (opened) for (let i = 0; i < 3; i++) this.tone(1500 + Math.random() * 1700, 1200 + Math.random() * 900, 0.05, level * 0.05, 'sine', 0.08 + Math.random() * 0.35)
  }

  /** A stick, an arm or a leg cutting the air. */
  swing(): void { this.burst('bandpass', 750, 0.9, 0.24, 0.07, 0.1) }

  /** Something slips into the backpack. */
  rustle(): void { this.burst('bandpass', 2100, 0.5, 0.16, 0.06, 0.03) }

  /** Jackdaws that were startled: wings, and their voices. */
  flush(): void {
    const beats = 16
    for (let i = 0; i < beats; i++) this.burst('bandpass', 620 * (0.8 + Math.random() * 0.5), 0.9, 0.05, 0.1 * (1 - (0.7 * i) / beats), 0.012, i * 0.1 + Math.random() * 0.06)
    for (let i = 0; i < 9; i++) this.call(0.15 + i * 0.42 + Math.random() * 0.4)
  }

  /** "Tchack" of a jackdaw. */
  private call(delay: number): void {
    const base = 920 + Math.random() * 260
    this.tone(base * 1.25, base * 0.72, 0.13, 0.02, 'sine', delay)
    this.burst('bandpass', base * 1.6, 3, 0.12, 0.07, 0.01, delay)
  }

  /** Twigs rattling, then whatever falls from them. */
  shake(drops: number, snow: number, leaves: number): void {
    this.burst('bandpass', 1500, 0.6, 0.5, 0.12, 0.05)
    this.burst('highpass', 3200, 0.4, 0.7, 0.03 + leaves * 0.09, 0.1, 0.08)
    if (drops > 0.02) for (let i = 0; i < 26 * drops + 4; i++) this.burst('bandpass', 1500 + Math.random() * 3000, 2.2, 0.035, 0.05 * Math.random(), 0.002, 0.5 + Math.random() * 1.6)
    if (snow > 0.02) for (let i = 0; i < 9 * snow + 2; i++) this.burst('lowpass', 380, 0.5, 0.22, 0.2 * Math.random() * snow + 0.02, 0.02, 0.6 + Math.random() * 1.7)
  }

  /** Somebody moves along twigs, so many metres of them with `leaves` and so many of bare `twigs`, `distance` metres away. */
  brush(leaves: number, twigs: number, distance = 0): void {
    const level = 1 / (1 + distance * STEP_FADE)
    if (level < UNHEARD) return
    for (const [metres, { often, hertz, q, seconds, level: loud, attack }] of [[leaves, BRUSH.leaves], [twigs, BRUSH.twigs]] as const) {
      if (Math.random() < Math.min(BRUSH.most, metres * often)) this.burst('bandpass', between(hertz), q, between(seconds), level * between(loud), attack)
    }
  }

  /** `drops` let go of the twigs around somebody, `distance` metres away. */
  patter(drops: number, distance = 0): void {
    const level = 1 / (1 + distance * STEP_FADE)
    if (level < UNHEARD) return
    for (let n = 0; n < drops; n++) {
      if (Math.random() < PATTER.heard) this.burst('bandpass', lerp(...PATTER.tick, Math.random()), 2.2, 0.035, level * lerp(...PATTER.level, Math.random()), 0.002, lerp(...PATTER.falls, Math.random()))
    }
  }
}
