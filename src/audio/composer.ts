import { clamp, lerp } from '../core/math'
import { between, pick, type Random } from '../core/random'
import { midiOf, type Contour, type Figure, type Note, type Piece, type Voice } from './score'

export interface Bar { readonly seconds: number; readonly notes: readonly Note[] }

/** A piece goes on in sections of about so many seconds. Behind each it breathes: so long that one hears the forest, and never so long that one thinks it has stopped. */
const SECTION = [75, 130] as const
const REST = [8, 19] as const
/** Bars for each chord. */
const HELD = 2

/** Tunes as steps of the scale from their first note. They are cut, moved and varied while they are played. */
const TUNES: Readonly<Record<Contour, readonly (readonly number[])[]>> = {
  arch: [[0, 2, 4, 2], [0, 1, 2, 4, 2], [0, 2, 3, 2, 0], [0, 4, 2], [0, 2, 1]],
  call: [[0, 3], [2, 0], [0, 2, 1], [0, -2, 0], [0, 4, 3]],
  fall: [[0, -3, -5], [0, -2, -3], [0, -2, -5, -7], [0, -4], [0, -2, -3, -5, -7]],
  leaps: [[0, 4, 7, 4], [0, -3, -7], [0, 4, 8, 7], [0, -4, 0, 3]],
  rise: [[0, 2, 4, 7], [0, 3, 5, 7], [0, 4, 5, 7], [0, 2, 4], [0, 1, 4, 5]],
  wave: [[0, 1, 0, -2], [0, -1, 0, -2], [0, -1, 1, 0], [0, -1, -2, -1], [0, 1, 2, 1, 0, -1]],
}
interface Tune { readonly steps: readonly number[]; /** When each note begins, 0..1 of a bar. */ readonly at: readonly number[] }

/** Notes of these are held until the next one begins; those of the others ring by themselves. */
const HOLDS: ReadonlySet<Voice> = new Set(['flute', 'glass', 'horn', 'reed', 'strings', 'voices'])
/** Steps of the scale between which tunes stay, and the one that they come back to. */
const RANGE = { lowest: -3, middle: 3, highest: 10 } as const
/** Part of a bar in which a tune has to be over, so that its last note rings. */
const TUNE_ENDS = 0.7
/** Beats from one note of a tune to the next, and how often each of them. */
const GAPS = [1, 1, 2, 2, 2, 3] as const
/** Nobody plays exactly on the beat: later by up to this share of it. */
const LATE = 0.16
/** How often a tune is changed a little when it comes back: a note is left out, or it ends elsewhere. */
const VARIED = { shorter: 0.25, otherEnd: 0.3 } as const

/** Loudness of the parts, 0..1. */
const LOUD = { tune: [0.32, 0.68], last: 0.8, answer: [0.22, 0.42], run: [0.2, 0.42], drops: [0.14, 0.32] } as const
/** The drone goes with the chords: next to soft ones it would be all that one hears. */
const DRONE = 0.7
/** A run over a chord: notes, and seconds between them. */
const RUN = { notes: [5, 9], every: [0.3, 0.52], begins: 0.3 } as const
const DROPS = { notes: [2, 5], until: 0.9 } as const

/** The step nearest to `step` that belongs to the chord, in whatever octave. */
const inChord = (chord: readonly number[], step: number, size: number): number =>
  chord.reduce((best, tone) => {
    const near = tone + size * Math.round((step - tone) / size)
    return Math.abs(near - step) < Math.abs(best - step) ? near : best
  }, Infinity)

interface Section { readonly bars: number; readonly row: Piece['rows'][number]; readonly tune: Tune }

/** Writes an endless piece while it plays. It is different every time, but a tune stays for a while and comes back. */
export class Composer {
  private section: Section
  private bar = 0
  /** The step on which the last tune ended: the next one begins near it. */
  private last: number = RANGE.middle
  private resting = false

  constructor(readonly piece: Piece, private readonly random: Random) { this.section = this.begin(null) }

  /** Whether the last bar was a pause: whoever waits for the end of the bar need not wait for this one. */
  get isResting(): boolean { return this.resting }

  next(): Bar {
    this.resting = this.bar === this.section.bars
    if (this.resting) {
      this.section = this.begin(this.section.row)
      this.bar = 0
      return { seconds: between(this.random, ...REST), notes: [] }
    }
    return { seconds: this.piece.barSeconds, notes: this.write(this.bar++) }
  }

  private begin(before: Section['row'] | null): Section {
    const { random, piece: { rows, barSeconds } } = this
    const others = rows.filter((row) => row !== before)
    // Whole chords only.
    const bars = HELD * Math.max(2, Math.round(between(random, ...SECTION) / barSeconds / HELD))
    return { bars, row: pick(random, others.length > 0 ? others : rows), tune: this.invent() }
  }

  /** A tune for the next section. */
  private invent(): Tune {
    const { random, piece: { contours, density, steps } } = this
    const wanted = clamp(Math.round(density * steps * between(random, 0.8, 1.3)), 2, 6)
    const shapes = TUNES[pick(random, contours)]
    const fitting = shapes.filter(({ length }) => Math.abs(length - wanted) <= 1)
    const shape = pick(random, fitting.length > 0 ? fitting : shapes)
    const beats = [random() < 0.6 ? 0 : 1]
    for (let n = 1; n < shape.length; n++) beats.push(beats[n - 1]! + pick(random, GAPS))
    const long = beats.at(-1)! / steps
    return { steps: shape, at: beats.map((beat) => (beat / steps) * Math.min(1, TUNE_ENDS / Math.max(1e-6, long))) }
  }

  private write(bar: number): readonly Note[] {
    const { random, piece, section: { bars, row, tune } } = this
    // It ends with the chord with which it began.
    const chord = bar >= bars - HELD ? row[0]! : row[Math.floor(bar / HELD) % row.length]!
    const isOpening = bar === 0
    // Behind the first chord the tune comes for certain: it says where one is.
    const chance = isOpening ? 0 : bar === 1 ? 1 : (piece.density * piece.steps) / tune.steps.length
    const sung = random() < chance ? this.sing(chord) : []
    return [
      ...this.hold(chord), ...(piece.drone && bar % HELD === 0 ? this.hum(chord) : []), ...sung, ...(isOpening ? [] : this.answer(chord, sung)),
      ...(isOpening ? [] : piece.figures.flatMap((figure) => (random() < figure.chance ? this.adorn(chord, figure) : []))),
    ]
  }

  private note(voice: Voice, step: number, start: number, duration: number, velocity: number): Note {
    const { piece } = this
    return { voice, midi: midiOf(piece, voice, step), start: clamp(start, 0, piece.barSeconds - 0.01), duration, velocity }
  }

  /** The chord, one voice after the other. */
  private hold(chord: readonly number[]): readonly Note[] {
    const { random, piece: { pad, padVelocity, barSeconds } } = this
    return chord.map((step, n) => this.note(pad, step, n * 0.5 + between(random, 0, 0.5), barSeconds + 2.5, padVelocity * between(random, 0.75, 1)))
  }

  /** A low note for as long as the chord lasts. */
  private hum(chord: readonly number[]): readonly Note[] {
    return [this.note('drone', chord[0]! > 4 ? 4 : 0, 0, this.piece.barSeconds * HELD + 3, this.piece.padVelocity * DRONE)]
  }

  private sing(chord: readonly number[]): readonly Note[] {
    const { random, last, piece: { lead, steps, scale, barSeconds }, section: { tune } } = this
    const size = scale.length
    const first = inChord(chord, lerp(last, RANGE.middle, 0.4) - (Math.max(...tune.steps) + Math.min(...tune.steps)) / 2, size)
    const skipped = tune.steps.length > 2 && random() < VARIED.shorter ? 1 + Math.floor(random() * (tune.steps.length - 2)) : -1
    const notes = tune.steps.map((step, n) => ({ step: first + step, at: tune.at[n]! })).filter((_, n) => n !== skipped)
    const end = notes.at(-1)!
    const goal = inChord(chord, end.step + (random() < VARIED.otherEnd ? pick(random, [-2, 2]) : 0), size)
    const [low, high] = [Math.min(goal, ...notes.map(({ step }) => step)), Math.max(goal, ...notes.map(({ step }) => step))]
    // The whole tune moves: with single notes in another octave it would be another one.
    const shift = high > RANGE.highest ? -size : low < RANGE.lowest ? size : 0
    this.last = goal + shift
    const beat = barSeconds / steps
    const starts = notes.map(({ at }) => at * barSeconds + between(random, 0, beat * LATE))
    return notes.map(({ step }, n) => {
      const isLast = n === notes.length - 1
      const velocity = between(random, ...LOUD.tune) * (isLast ? LOUD.last : 1)
      const ring = between(random, 2.2, 5)
      const duration = HOLDS.has(lead) && !isLast ? Math.max(0.35, starts[n + 1]! - starts[n]! + 0.12) : ring
      return this.note(lead, (isLast ? goal : step) + shift, starts[n]!, duration, velocity)
    })
  }

  /** Somebody else has heard the tune and says its end again, or one note where there was none. */
  private answer(chord: readonly number[], sung: readonly Note[]): readonly Note[] {
    const { random, last, piece: { answer, echo, barSeconds, scale } } = this
    if (random() >= echo) return []
    const from = Math.max(barSeconds * between(random, 0.35, 0.6), (sung.at(-1)?.start ?? 0) + between(random, 0.9, 1.8))
    const steps = sung.length > 1 && random() < 0.5 ? [last + pick(random, [-1, 1]), last] : [inChord(chord, last + pick(random, [-2, 0, 2]), scale.length)]
    const every = between(random, 0.5, 0.95)
    return steps.map((step, n) => ({ step, at: from + n * every, isLast: n === steps.length - 1 })).filter(({ at }) => at < barSeconds)
      .map(({ step, at, isLast }) => this.note(answer, step, at, HOLDS.has(answer) ? (isLast ? between(random, 2.5, 5) : every + 0.1) : 3.5, between(random, ...LOUD.answer)))
  }

  /** What plays around the tune. */
  private adorn(chord: readonly number[], { voice, kind }: Figure): readonly Note[] {
    const { random, piece: { barSeconds, scale } } = this
    const size = scale.length
    const tones = [...new Set(chord.map((step) => ((step % size) + size) % size))].sort((a, b) => a - b)
    const toneAt = (n: number): number => tones[((n % tones.length) + tones.length) % tones.length]! + size * Math.floor(n / tones.length)
    if (kind === 'drops') {
      return Array.from({ length: Math.round(between(random, ...DROPS.notes)) }, () =>
        this.note(voice, toneAt(Math.floor(random() * tones.length * 2)), random() * DROPS.until * barSeconds, 3, between(random, ...LOUD.drops)))
    }
    const count = Math.round(between(random, ...RUN.notes))
    const [begins, every] = [random() * RUN.begins * barSeconds, between(random, ...RUN.every)]
    const isDown = random() < 0.3
    return Array.from({ length: count }, (_, n) => {
      const along = n / (count - 1)
      // It gets slower toward its end, and is loudest in the middle.
      return { step: toneAt(isDown ? count - 1 - n : n), at: begins + every * (n + 0.6 * along * along * n * 0.5), velocity: lerp(LOUD.run[0], LOUD.run[1], Math.sin(Math.PI * (0.15 + 0.7 * along))) }
    }).filter(({ at }) => at < barSeconds).map(({ step, at, velocity }) => this.note(voice, step, at, 3.5, velocity * between(random, 0.85, 1)))
  }
}
