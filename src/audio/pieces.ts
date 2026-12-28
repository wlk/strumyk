import type { Season, Weather } from '../config/settings'
import { clamp } from '../core/math'
import type { Region } from './regions'
import { SCALES, type Contour, type Figure, type Piece, type Voice } from './score'

/*
 * Every season, weather and kind of land has a piece of its own, made of three layers instead of a hundred scores: a season gives
 * key, scale, chords and pace, the weather slows, darkens or thins it, and the land says who plays, how wide it sounds, and
 * which way the tunes go. The forest leaves the instruments to season and weather: that is the music in which the walk begins.
 */

/** What a season gives: the piece as it is in the forest on a clear day. */
interface SeasonScore extends Pick<Piece, 'root' | 'scale' | 'barSeconds' | 'rows' | 'lead' | 'answer' | 'padVelocity' | 'drone' | 'density' | 'steps' | 'echo' | 'brightness' | 'space'> {
  /** What still tells of the season where others have the tune. */
  readonly glint: Figure
}
const SEASON_SCORES: Readonly<Record<Season, SeasonScore>> = {
  // Buds and birds: major chords, plucked strings.
  spring: {
    root: 48, scale: SCALES.ionian, barSeconds: 5.6, lead: 'pluck', answer: 'bell', padVelocity: 0.32, drone: false, density: 0.55, steps: 8, echo: 0.5, brightness: 1500, space: 0.4,
    rows: [[[0, 2, 4, 8], [3, 5, 7], [5, 7, 9], [4, 6, 8]], [[0, 4, 9], [5, 7, 9, 11], [3, 5, 7, 9], [4, 7, 8]], [[0, 2, 4, 6], [1, 3, 5, 7], [2, 4, 6, 9], [3, 5, 8]]],
    glint: { voice: 'pluck', kind: 'drops', chance: 0.22 },
  },
  // Warm and wide, with the raised fourth that lets everything float.
  summer: {
    root: 43, scale: SCALES.lydian, barSeconds: 6.8, lead: 'pluck', answer: 'piano', padVelocity: 0.36, drone: false, density: 0.44, steps: 8, echo: 0.3, brightness: 1300, space: 0.4,
    rows: [[[0, 2, 4, 6], [1, 3, 5], [4, 6, 8], [5, 7, 9]], [[0, 4, 8], [2, 6, 9], [1, 5, 10], [0, 4, 9]], [[5, 9, 11], [4, 8, 9], [1, 3, 8], [0, 2, 6, 8]]],
    glint: { voice: 'kalimba', kind: 'drops', chance: 0.22 },
  },
  // Falling leaves: slow minor chords and a sparse piano line.
  autumn: {
    root: 45, scale: SCALES.aeolian, barSeconds: 8.5, lead: 'piano', answer: 'pluck', padVelocity: 0.5, drone: false, density: 0.36, steps: 8, echo: 0.35, brightness: 900, space: 0.6,
    rows: [[[0, 2, 4, 8], [5, 7, 9], [2, 4, 6, 8], [6, 8, 10], [3, 5, 7]], [[0, 4, 8], [3, 7, 9], [5, 9, 11], [4, 8, 10]], [[0, 2, 4, 6], [2, 6, 9], [6, 8, 11], [5, 7, 11]]],
    glint: { voice: 'piano', kind: 'drops', chance: 0.18 },
  },
  // Bare trees: open fifths, much air between the notes.
  lateAutumn: {
    root: 38, scale: SCALES.dorian, barSeconds: 9.5, lead: 'piano', answer: 'pluck', padVelocity: 0.6, drone: true, density: 0.34, steps: 8, echo: 0.4, brightness: 880, space: 0.62,
    rows: [[[0, 4, 8], [3, 7, 9], [0, 4, 9], [5, 9, 11], [1, 4, 8]], [[0, 4, 8], [6, 10, 11], [2, 6, 9], [3, 7, 12]], [[0, 2, 8], [4, 8, 11], [3, 5, 9], [1, 5, 7]]],
    glint: { voice: 'piano', kind: 'drops', chance: 0.14 },
  },
  // Snow: high glassy bells over a cold open chord, much silence.
  winter: {
    root: 40, scale: SCALES.aeolian, barSeconds: 10.5, lead: 'bell', answer: 'piano', padVelocity: 0.55, drone: true, density: 0.28, steps: 9, echo: 0.3, brightness: 1100, space: 0.82,
    rows: [[[0, 4, 8], [5, 9, 11], [0, 4, 7], [2, 6, 9], [3, 7, 8]], [[0, 4, 9], [6, 10, 11], [2, 6, 8], [5, 7, 11]]],
    glint: { voice: 'bell', kind: 'drops', chance: 0.2 },
  },
}

/** What the weather makes of it. Factors, but `space` is added. Who has tune and answer counts in the forest only. */
interface Tint {
  readonly pace: number
  readonly density: number
  readonly pad: number
  readonly brightness: number
  readonly space: number
  readonly drone?: boolean
  readonly lead?: Voice
  readonly answer?: Voice
  readonly figure?: Figure
}
const TINTS: Readonly<Record<Weather, Tint>> = {
  clear: { pace: 1, density: 1, pad: 1, brightness: 1, space: 0 },
  overcast: { pace: 1.05, density: 0.9, pad: 1, brightness: 0.88, space: 0.04 },
  // Thick fog: low drone, wide dark chords, a lonely felt piano, a far horn.
  fog: { pace: 1.17, density: 0.7, pad: 1.05, brightness: 0.7, space: 0.13, drone: true, lead: 'piano', answer: 'horn' },
  // High single notes that fall between the others.
  rain: { pace: 1.1, density: 1.05, pad: 0.85, brightness: 0.85, space: 0, lead: 'piano', answer: 'bell', figure: { voice: 'bell', kind: 'drops', chance: 0.4 } },
  snow: { pace: 1.06, density: 0.9, pad: 1, brightness: 1, space: 0.06, drone: true, lead: 'bell', answer: 'piano' },
}

/** What the land makes of it. Factors, but `space` is added. */
interface Colour {
  /** The key lies so many fifths above that of the forest: one is six notes out of seven that stay. */
  readonly fifths: -1 | 0 | 1
  readonly pad: Voice
  /** Who has the tune, and who has it where that would be the same as in the forest. Without one the season says so. */
  readonly lead?: Voice
  readonly instead?: Voice
  readonly answer?: Voice
  readonly contours: readonly Contour[]
  readonly pace: number
  readonly density: number
  readonly echo: number
  /** Loudness of chords and drone: other instruments and a drone where there was none must not make the music louder. */
  readonly loud: number
  readonly figures: readonly Figure[]
  readonly drone?: boolean
  readonly brightness: number
  readonly space: number
}
const COLOURS: Readonly<Record<Region, Colour>> = {
  // Still water and moss: a low clarinet over dark strings, and wooden drops.
  fen: {
    fifths: 0, pad: 'strings', lead: 'reed', answer: 'kalimba', contours: ['wave', 'call'], pace: 1.06, density: 0.95, echo: 0.7, loud: 0.9,
    figures: [{ voice: 'kalimba', kind: 'drops', chance: 0.35 }], drone: true, brightness: 0.8, space: 0.06,
  },
  forest: { fifths: 0, pad: 'pad', contours: ['arch', 'wave'], pace: 1, density: 1, echo: 1, loud: 1, figures: [], brightness: 1, space: 0 },
  // Wide water: long tones like wet glass, and a harp that runs over them.
  lake: {
    fifths: 0, pad: 'strings', lead: 'glass', answer: 'flute', contours: ['rise', 'fall'], pace: 1.06, density: 0.8, echo: 0.6, loud: 1.15,
    figures: [{ voice: 'harp', kind: 'run', chance: 0.6 }], drone: false, brightness: 1.1, space: 0.12,
  },
  // Great old trunks: low voices, a cello, a flute from far away.
  oldForest: {
    fifths: -1, pad: 'voices', lead: 'strings', answer: 'flute', contours: ['call', 'arch'], pace: 1.1, density: 0.9, echo: 0.8, loud: 0.8, figures: [], drone: true, brightness: 0.8, space: 0.14,
  },
  // Wind and grass: a wooden flute and a harp, and nothing that throws the sound back.
  open: {
    fifths: 1, pad: 'pad', lead: 'flute', answer: 'harp', contours: ['rise', 'arch'], pace: 1, density: 0.95, echo: 0.6, loud: 1.15,
    figures: [{ voice: 'harp', kind: 'run', chance: 0.35 }], drone: false, brightness: 1.2, space: -0.12,
  },
  // Cold stone: hollow chords, bells that fall, a horn between the walls.
  rock: {
    fifths: -1, pad: 'glass', lead: 'bell', instead: 'piano', answer: 'horn', contours: ['fall', 'leaps'], pace: 1.08, density: 0.9, echo: 0.8, loud: 0.88, figures: [], drone: true, brightness: 0.8, space: 0.15,
  },
  // Somebody lived here once: a harp in open fifths under a vault of voices.
  ruins: {
    fifths: -1, pad: 'voices', lead: 'harp', answer: 'flute', contours: ['leaps', 'call'], pace: 1.1, density: 0.95, echo: 0.7, loud: 0.8, figures: [], drone: true, brightness: 0.8, space: 0.2,
  },
}

/** A chord lasts two bars: with longer ones nothing seems to happen any more, seconds. */
const LONGEST_BAR = 12
/** The chances of figures above are for a bar of so many seconds, and none is more likely than this. */
const FIGURES = { bar: 9, most: 0.8 } as const
const SPACE = [0.2, 0.95] as const
/** The lowest root that a piece may have: the octave from there on holds all of them. */
const LOWEST_ROOT = 36

const inKey = (root: number, fifths: number): number => LOWEST_ROOT + ((((root + 7 * fifths - LOWEST_ROOT) % 12) + 12) % 12)

export const pieceFor = (season: Season, weather: Weather, region: Region): Piece => {
  const [score, tint, colour] = [SEASON_SCORES[season], TINTS[weather], COLOURS[region]]
  const { glint, ...own } = score
  const [usual, reply] = [tint.lead ?? own.lead, tint.answer ?? own.answer]
  const lead = colour.lead === undefined ? usual : colour.lead === usual ? colour.instead ?? colour.lead : colour.lead
  const barSeconds = Math.min(LONGEST_BAR, own.barSeconds * tint.pace * colour.pace)
  return {
    ...own,
    root: colour.fifths === 0 ? own.root : inKey(own.root, colour.fifths),
    barSeconds,
    pad: colour.pad,
    padVelocity: own.padVelocity * tint.pad * colour.loud,
    drone: colour.drone ?? tint.drone ?? own.drone,
    lead,
    answer: colour.answer ?? reply,
    contours: colour.contours,
    density: own.density * tint.density * colour.density,
    echo: own.echo * colour.echo,
    figures: [...colour.figures, ...(colour.lead ? [glint] : []), ...(tint.figure ? [tint.figure] : [])]
      .map((figure) => ({ ...figure, chance: Math.min(FIGURES.most, (figure.chance * barSeconds) / FIGURES.bar) })),
    brightness: own.brightness * tint.brightness * colour.brightness,
    space: clamp(own.space + tint.space + colour.space, ...SPACE),
  }
}
