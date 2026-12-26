import type { Season, Weather } from '../config/settings'
import { between, pick, type Random } from '../core/random'

export type Voice = 'drone' | 'pad' | 'piano' | 'bell' | 'pluck' | 'horn'
export type MoodName = 'mist' | 'autumn' | 'winter' | 'rain' | 'spring' | 'summer'

export interface Note {
  readonly voice: Voice
  readonly midi: number
  /** Seconds from the start of the bar. */
  readonly start: number
  readonly duration: number
  readonly velocity: number
}

export interface Mood {
  readonly root: number
  /** Semitones above the root. */
  readonly scale: readonly number[]
  readonly barSeconds: number
  /** Chords as steps of the scale. */
  readonly chords: readonly (readonly number[])[]
  readonly lead: Voice
  readonly leadOctave: number
  /** Chance that a step of the bar carries a melody note. */
  readonly density: number
  readonly steps: number
  /** Chance of a second, echoing voice in a bar. */
  readonly echo: number
  readonly echoVoice: Voice
  readonly padVelocity: number
  readonly drone: boolean
  /** Brightness of the pad filter in Hz and the share of reverb. */
  readonly brightness: number
  readonly space: number
}

const AEOLIAN = [0, 2, 3, 5, 7, 8, 10] as const
const DORIAN = [0, 2, 3, 5, 7, 9, 10] as const
const LYDIAN = [0, 2, 4, 6, 7, 9, 11] as const
const IONIAN = [0, 2, 4, 5, 7, 9, 11] as const

export const MOODS: Record<MoodName, Mood> = {
  // Thick fog among bare trees: low drone, wide dark pads, a lonely felt piano, a far horn.
  mist: {
    root: 38, scale: DORIAN, barSeconds: 11, chords: [[0, 4, 8], [3, 7, 9], [0, 4, 9], [5, 9, 11], [1, 4, 8]],
    lead: 'piano', leadOctave: 2, density: 0.24, steps: 8, echo: 0.4, echoVoice: 'horn', padVelocity: 0.62, drone: true, brightness: 620, space: 0.75,
  },
  // Falling leaves: slow minor chords and a sparse piano line.
  autumn: {
    root: 45, scale: AEOLIAN, barSeconds: 8.5, chords: [[0, 2, 4, 8], [5, 7, 9], [2, 4, 6, 8], [6, 8, 10], [3, 5, 7]],
    lead: 'piano', leadOctave: 1, density: 0.36, steps: 8, echo: 0.35, echoVoice: 'pluck', padVelocity: 0.5, drone: false, brightness: 900, space: 0.6,
  },
  // Snow: high glassy bells over a cold open chord, much silence.
  winter: {
    root: 40, scale: AEOLIAN, barSeconds: 10.5, chords: [[0, 4, 8], [5, 9, 11], [0, 4, 7], [2, 6, 9], [3, 7, 8]],
    lead: 'bell', leadOctave: 3, density: 0.28, steps: 9, echo: 0.3, echoVoice: 'piano', padVelocity: 0.55, drone: true, brightness: 1100, space: 0.85,
  },
  rain: {
    root: 43, scale: AEOLIAN, barSeconds: 7.5, chords: [[0, 2, 4, 6], [5, 7, 9], [3, 5, 7, 9], [6, 8, 10]],
    lead: 'piano', leadOctave: 1, density: 0.5, steps: 10, echo: 0.25, echoVoice: 'bell', padVelocity: 0.4, drone: false, brightness: 760, space: 0.55,
  },
  spring: {
    root: 48, scale: IONIAN, barSeconds: 5.6, chords: [[0, 2, 4, 8], [3, 5, 7], [5, 7, 9], [4, 6, 8]],
    lead: 'pluck', leadOctave: 1, density: 0.62, steps: 8, echo: 0.5, echoVoice: 'bell', padVelocity: 0.32, drone: false, brightness: 1500, space: 0.4,
  },
  summer: {
    root: 43, scale: LYDIAN, barSeconds: 6.8, chords: [[0, 2, 4, 6], [1, 3, 5], [4, 6, 8], [5, 7, 9]],
    lead: 'pluck', leadOctave: 1, density: 0.46, steps: 8, echo: 0.3, echoVoice: 'piano', padVelocity: 0.36, drone: false, brightness: 1300, space: 0.4,
  },
}

export const chooseMood = (season: Season, weather: Weather): MoodName => {
  if (season === 'winter' || weather === 'snow') return 'winter'
  if (weather === 'fog') return 'mist'
  if (weather === 'rain') return 'rain'
  if (season === 'autumn' || season === 'lateAutumn') return 'autumn'
  return season
}

/** Notes above this sound shrill. */
const HIGHEST = 93

const toMidi = (mood: Mood, step: number, octave = 0): number => {
  const size = mood.scale.length
  const midi = mood.root + mood.scale[((step % size) + size) % size]! + 12 * (Math.floor(step / size) + octave)
  return midi > HIGHEST ? midi - 12 : midi
}

const melody = (mood: Mood, chord: readonly number[], random: Random): readonly Note[] => {
  const step = mood.barSeconds / mood.steps
  let at = pick(random, chord)
  return Array.from({ length: mood.steps }, (_, i): Note | null => {
    if (random() > mood.density * (i === 0 ? 1.4 : 1)) return null
    // Mostly chord tones, now and then a neighbour, so lines move in small steps.
    at = random() < 0.65 ? pick(random, chord) : at + pick(random, [-1, 1, 2])
    return {
      voice: mood.lead, midi: toMidi(mood, Math.max(-2, Math.min(9, at)), mood.leadOctave), start: Math.min(i * step + between(random, 0, step * 0.16), mood.barSeconds - 0.01),
      duration: between(random, 2.2, 5), velocity: between(random, 0.3, 0.72),
    }
  }).filter((n): n is Note => n !== null)
}

/** One bar of music. Different every time, but always inside the mood. */
export const composeBar = (mood: Mood, bar: number, random: Random): readonly Note[] => {
  // Two bars per chord in slow walk, with a rare step aside.
  const chord = mood.chords[(Math.floor(bar / 2) + (random() < 0.12 ? 1 : 0)) % mood.chords.length]!
  const pad = chord.map((step, i): Note => ({
    voice: 'pad', midi: toMidi(mood, step, 1), start: i * 0.5 + between(random, 0, 0.5), duration: mood.barSeconds + 2.5, velocity: mood.padVelocity * between(random, 0.75, 1),
  }))
  const drone: readonly Note[] = mood.drone && bar % 2 === 0
    ? [{ voice: 'drone', midi: toMidi(mood, chord[0]! > 4 ? 4 : 0, 0), start: 0, duration: mood.barSeconds * 2 + 3, velocity: 0.6 }]
    : []
  const echo: readonly Note[] = random() < mood.echo
    ? [{
        voice: mood.echoVoice, midi: toMidi(mood, pick(random, chord), mood.echoVoice === 'horn' ? 0 : mood.echoVoice === 'bell' ? 3 : 2),
        start: mood.barSeconds * between(random, 0.35, 0.7), duration: mood.echoVoice === 'horn' ? 6 : 3.5, velocity: between(random, 0.22, 0.45),
      }]
    : []
  return [...drone, ...pad, ...melody(mood, chord, random), ...echo]
}
