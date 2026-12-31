import type { Voice } from './fauna'
import type { Season, Settings, Weather } from './settings'

/** Birds that are only seen in the air: they pass over the forest, or hunt over open water. */
export const SKY_BIRDS = ['swallow', 'pigeon', 'rook', 'raven', 'starling', 'fieldfare', 'mallard', 'heron', 'stork', 'eagle', 'crane', 'goose'] as const
export type SkyBird = (typeof SKY_BIRDS)[number]

/** How birds pass: over the crowns, between the trunks, along the stream, in circles over an open place, or high up on a long journey. */
export type Manner = 'over' | 'through' | 'along' | 'circles' | 'journey'
/** How they keep together: like birds that happen to go the same way, as one cloud, or in a wedge. */
export type Formation = 'loose' | 'cloud' | 'wedge'

export interface Habits {
  /** From tip to tip of the wings, metres. */
  readonly span: number
  /** On its way from one place to another, metres per second: as radar has measured it (Alerstam 2007, Bruderer and Boldt 2001). */
  readonly speed: number
  /** Beats of the wings per second. */
  readonly beats: number
  /** Share of the time in which the wings rest, and how long it takes until they rest again, seconds. */
  readonly glides: number
  readonly bout: number
  /** The fewest and the most that come together, and how many metres one keeps from the other. */
  readonly flock: readonly [least: number, most: number]
  readonly room: number
  readonly formation: Formation
  /** What they let hear on their way. */
  readonly voice?: Voice
}

export const HABITS: Readonly<Record<SkyBird, Habits>> = {
  swallow: { span: 0.33, speed: 10, beats: 5.6, glides: 0.4, bout: 1.5, flock: [3, 6], room: 5, formation: 'loose', voice: 'swallow' },
  pigeon: { span: 0.76, speed: 16.3, beats: 5, glides: 0, bout: 6, flock: [1, 5], room: 2.4, formation: 'loose' },
  rook: { span: 0.92, speed: 12, beats: 3.3, glides: 0.15, bout: 6, flock: [5, 14], room: 4.5, formation: 'loose', voice: 'rook' },
  raven: { span: 1.28, speed: 14.3, beats: 3, glides: 0.3, bout: 7, flock: [1, 2], room: 6, formation: 'loose', voice: 'raven' },
  starling: { span: 0.4, speed: 14, beats: 9, glides: 0.35, bout: 1.2, flock: [18, 44], room: 1.1, formation: 'cloud' },
  fieldfare: { span: 0.42, speed: 12.7, beats: 7.5, glides: 0.35, bout: 1.1, flock: [5, 16], room: 3, formation: 'loose', voice: 'fieldfare' },
  mallard: { span: 0.9, speed: 18.5, beats: 7, glides: 0, bout: 6, flock: [2, 5], room: 2, formation: 'loose', voice: 'mallard' },
  heron: { span: 1.85, speed: 11.8, beats: 2.1, glides: 0.06, bout: 12, flock: [1, 1], room: 8, formation: 'loose', voice: 'heron' },
  stork: { span: 2.1, speed: 16, beats: 2.2, glides: 0.75, bout: 11, flock: [1, 2], room: 12, formation: 'loose' },
  eagle: { span: 2.3, speed: 13.6, beats: 2, glides: 0.8, bout: 12, flock: [1, 1], room: 14, formation: 'loose' },
  crane: { span: 2.3, speed: 14, beats: 2.3, glides: 0.12, bout: 9, flock: [7, 19], room: 2.6, formation: 'wedge', voice: 'crane' },
  goose: { span: 1.5, speed: 17, beats: 3.8, glides: 0, bout: 6, flock: [9, 25], room: 2.1, formation: 'wedge', voice: 'goose' },
}

/** Between trunks and along a winding stream nobody is as fast as under the open sky, and who circles glides slowly: shares of the speed. */
const PACES: Readonly<Record<Manner, number>> = { over: 1, through: 0.7, along: 0.8, circles: 0.65, journey: 1 }
/** Metres per second. */
export const paceOf = (bird: SkyBird, manner: Manner): number => HABITS[bird].speed * PACES[manner]

/** One kind of birds in the way in which it passes, and how often that is, compared to the others. */
export type Passing = readonly [bird: SkyBird, manner: Manner, share: number]

/**
 * Who passes over the forest in which season. A kind that is missing is in the south, or stays where nobody sees it.
 * Over the crowns only large birds and great flocks are noticed: small ones keep to the stream, or fly between the trunks.
 */
const PASSING: Readonly<Record<Season, readonly Passing[]>> = {
  spring: [
    ['pigeon', 'along', 1.2], ['pigeon', 'through', 1.6], ['pigeon', 'over', 1], ['mallard', 'along', 1.2], ['heron', 'along', 1.2], ['raven', 'over', 0.8], ['raven', 'circles', 1],
    ['fieldfare', 'through', 0.6], ['starling', 'over', 0.5], ['swallow', 'along', 0.8], ['stork', 'circles', 1.6], ['eagle', 'circles', 1.2], ['crane', 'journey', 1.3], ['goose', 'journey', 0.6],
  ],
  summer: [
    ['pigeon', 'along', 1.6], ['pigeon', 'through', 1.8], ['pigeon', 'over', 0.8], ['mallard', 'along', 0.8], ['heron', 'along', 1.4], ['raven', 'over', 0.6], ['raven', 'circles', 1],
    ['starling', 'over', 0.6], ['swallow', 'along', 1.6], ['stork', 'circles', 2], ['eagle', 'circles', 1.2],
  ],
  autumn: [
    ['pigeon', 'over', 1], ['pigeon', 'through', 1.2], ['pigeon', 'along', 1], ['mallard', 'along', 1.3], ['heron', 'along', 1.2], ['raven', 'along', 0.6], ['raven', 'over', 0.7], ['raven', 'circles', 1],
    ['rook', 'over', 1.5], ['rook', 'along', 0.6], ['starling', 'over', 1], ['starling', 'along', 0.8], ['fieldfare', 'through', 1], ['fieldfare', 'along', 0.5], ['eagle', 'circles', 1.2], ['crane', 'journey', 1.5], ['goose', 'journey', 0.8],
  ],
  lateAutumn: [
    ['rook', 'over', 2], ['rook', 'along', 0.9], ['raven', 'over', 0.8], ['raven', 'along', 0.7], ['raven', 'through', 0.6], ['raven', 'circles', 1], ['fieldfare', 'along', 1.4], ['fieldfare', 'through', 2],
    ['mallard', 'along', 1.3], ['heron', 'along', 0.9], ['starling', 'over', 0.4], ['starling', 'along', 0.4], ['eagle', 'circles', 1.2], ['goose', 'journey', 1.6],
  ],
  winter: [
    ['rook', 'over', 2], ['rook', 'along', 0.9], ['raven', 'over', 1], ['raven', 'along', 1], ['raven', 'through', 0.8], ['raven', 'circles', 1.2], ['fieldfare', 'along', 1.6], ['fieldfare', 'through', 2.2],
    ['eagle', 'circles', 1.4],
  ],
}

/** Birds that stay over open water as long as it is their season, and how many of them. */
const HUNTING: Readonly<Record<Season, Readonly<Partial<Record<SkyBird, number>>>>> = {
  spring: { swallow: 1 }, summer: { swallow: 1.3 }, autumn: {}, lateAutumn: {}, winter: {},
}

/** Birds stay on their perches in bad weather. */
const FLYING_WEATHER: Readonly<Record<Weather, number>> = { clear: 1, overcast: 1, fog: 0.85, rain: 0.35, snow: 0.35 }
/** They want to see the ground: high up they fly only when the air is clear, and in mist few of them are over the crowns, where nobody would see them. */
const SEES_THE_GROUND: ReadonlySet<Weather> = new Set(['clear', 'overcast'])
const IN_MIST: Readonly<Record<Manner, number>> = { over: 0.2, through: 1, along: 1, circles: 0, journey: 0 }
/** Insects fly low before the rain, and not at all in it. */
const HUNTING_WEATHER: Readonly<Record<Weather, number>> = { clear: 1, overcast: 1, fog: 0.5, rain: 0, snow: 0 }

type Climate = Pick<Settings, 'season' | 'weather'>

export interface SkyTraffic {
  readonly passing: readonly Passing[]
  /** How often somebody passes, compared to a fine day. */
  readonly bustle: number
  /** How many hunt over open water, compared to a fine day in spring. */
  readonly hunting: Readonly<Partial<Record<SkyBird, number>>>
}

/** Who is in the air in this season and weather. */
export const trafficIn = ({ season, weather }: Climate): SkyTraffic => ({
  passing: SEES_THE_GROUND.has(weather) ? PASSING[season] : PASSING[season].map(([bird, manner, share]): Passing => [bird, manner, share * IN_MIST[manner]]).filter(([, , share]) => share > 0),
  bustle: FLYING_WEATHER[weather],
  hunting: Object.fromEntries(Object.entries(HUNTING[season]).map(([bird, count]) => [bird, count * HUNTING_WEATHER[weather]])),
})
