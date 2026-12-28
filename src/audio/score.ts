import { clamp } from '../core/math'

/** Who plays. The drone holds a low note under the others. */
export const VOICES = ['bell', 'drone', 'flute', 'glass', 'harp', 'horn', 'kalimba', 'pad', 'piano', 'pluck', 'reed', 'strings', 'voices'] as const
export type Voice = (typeof VOICES)[number]

export interface Note {
  readonly voice: Voice
  readonly midi: number
  /** Seconds from the start of the bar. */
  readonly start: number
  readonly duration: number
  readonly velocity: number
}

/** The way that a tune takes. */
export type Contour = 'arch' | 'call' | 'fall' | 'leaps' | 'rise' | 'wave'

/** Something that plays around the tune: a chord broken into single notes, or a few notes that fall like drops. */
export interface Figure {
  readonly voice: Voice
  readonly kind: 'run' | 'drops'
  /** Chance that a bar has it. */
  readonly chance: number
}

/** An endless piece of music. It is written while it plays, bar after bar, see composer.ts. */
export interface Piece {
  /** The lowest root, as a MIDI number, and the scale in semitones above it. */
  readonly root: number
  readonly scale: readonly number[]
  readonly barSeconds: number
  /** Chords as steps of the scale. Each section of the piece takes one of these rows. */
  readonly rows: readonly (readonly (readonly number[])[])[]
  /** Who holds the chords, and how loud. */
  readonly pad: Voice
  readonly padVelocity: number
  readonly drone: boolean
  /** Who has the tune, and who answers. */
  readonly lead: Voice
  readonly answer: Voice
  readonly contours: readonly Contour[]
  /** Chance that a step of the bar carries a note of the tune. */
  readonly density: number
  readonly steps: number
  /** Chance of an answer in a bar. */
  readonly echo: number
  readonly figures: readonly Figure[]
  /** Brightness of the chords in Hz, and the share of the sound that comes back from the forest. */
  readonly brightness: number
  readonly space: number
}

export const SCALES = {
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  ionian: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
} as const satisfies Readonly<Record<string, readonly number[]>>

/** Where each instrument sounds best: the root of its tunes lies as near as possible to the middle one. The others are its limits. MIDI numbers. */
const REGISTERS: Readonly<Record<Voice, readonly [lowest: number, root: number, highest: number]>> = {
  bell: [69, 79, 93],
  drone: [28, 40, 52],
  flute: [60, 67, 86],
  glass: [55, 64, 84],
  harp: [43, 57, 88],
  horn: [43, 52, 67],
  kalimba: [58, 68, 88],
  pad: [43, 55, 81],
  piano: [48, 60, 84],
  pluck: [48, 58, 84],
  reed: [45, 54, 76],
  strings: [40, 50, 74],
  voices: [43, 52, 74],
}

export const registerOf = (voice: Voice): readonly [lowest: number, highest: number] => [REGISTERS[voice][0], REGISTERS[voice][2]]

/** The note of an instrument for a step of the scale, 0 is the root. What lies outside its limits comes an octave closer. */
export const midiOf = ({ root, scale }: Pick<Piece, 'root' | 'scale'>, voice: Voice, step: number): number => {
  const [lowest, middle, highest] = REGISTERS[voice]
  const size = scale.length
  const own = root + 12 * Math.round((middle - root) / 12)
  const midi = own + scale[((step % size) + size) % size]! + 12 * Math.floor(step / size)
  const over = Math.max(0, Math.ceil((midi - highest) / 12)) - Math.max(0, Math.ceil((lowest - midi) / 12))
  return clamp(midi - 12 * over, 0, 127)
}
