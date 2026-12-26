import type { Season, Settings, Weather } from './settings'

/** Animals of northern Poland that come by now and then. */
export const ANIMALS = [
  'squirrel', 'roeDeer', 'wildBoar', 'fox', 'hare', 'hedgehog',
  'tits', 'blackbird', 'jay', 'woodpecker', 'bullfinches', 'kingfisher', 'mallards', 'cranes', 'geese', 'buzzard',
] as const
export type AnimalKind = (typeof ANIMALS)[number]

/** Every body that can be drawn: coats change with the season, and some males look different from females. */
export const LOOKS = [
  'squirrel', 'squirrelDark', 'squirrelWinter', 'roeBuck', 'roeDoe', 'roeWinter', 'fawn', 'boar', 'boarYoung', 'piglet', 'fox', 'hare', 'hedgehog',
  'greatTit', 'blueTit', 'blackbird', 'blackbirdHen', 'jay', 'woodpecker', 'woodpeckerHen', 'bullfinch', 'bullfinchHen', 'kingfisher',
  'drake', 'duck', 'crane', 'craneYoung', 'goose', 'buzzard', 'buzzardPale',
] as const
export type Look = (typeof LOOKS)[number]

export const VOICES = [
  'greatTit', 'chaffinch', 'chiffchaff', 'blackbird', 'robin', 'cuckoo', 'woodPigeon', 'oriole', 'drumming', 'bullfinch',
  'raven', 'jay', 'crane', 'goose', 'buzzard', 'mallard', 'grasshopper', 'boar',
] as const
export type Voice = (typeof VOICES)[number]

export const INSECTS = ['brimstone', 'orangeTip', 'peacock', 'admiral', 'demoiselle', 'bumblebee', 'midge'] as const
export type InsectKind = (typeof INSECTS)[number]

type PerSeason = Readonly<Partial<Record<Season, number>>>

/** Mean minutes between two visits. A season that is missing: asleep, in the south, or hidden. */
const MINUTES: Readonly<Record<AnimalKind, PerSeason>> = {
  squirrel: { spring: 1.5, summer: 1.5, autumn: 1.2, lateAutumn: 1.5, winter: 1.8 },
  roeDeer: { spring: 6, summer: 6, autumn: 6, lateAutumn: 5, winter: 5 },
  wildBoar: { spring: 18, summer: 22, autumn: 16, lateAutumn: 18, winter: 20 },
  fox: { spring: 13, summer: 14, autumn: 12, lateAutumn: 12, winter: 9 },
  hare: { spring: 7, summer: 10, autumn: 12, lateAutumn: 12, winter: 9 },
  hedgehog: { spring: 11, summer: 9, autumn: 9 },
  tits: { spring: 3, summer: 4, autumn: 3, lateAutumn: 2.5, winter: 2 },
  blackbird: { spring: 3, summer: 4, autumn: 5, lateAutumn: 6, winter: 9 },
  jay: { spring: 9, summer: 9, autumn: 3.5, lateAutumn: 4.5, winter: 7 },
  woodpecker: { spring: 5, summer: 8, autumn: 7, lateAutumn: 7, winter: 5 },
  bullfinches: { lateAutumn: 6, winter: 3 },
  kingfisher: { spring: 7, summer: 6, autumn: 7, lateAutumn: 10 },
  mallards: { spring: 2, summer: 2.5, autumn: 2, lateAutumn: 3 },
  cranes: { spring: 8, autumn: 7 },
  geese: { spring: 14, lateAutumn: 7 },
  buzzard: { spring: 8, summer: 6, autumn: 10 },
}

/** Rain and snow keep animals under cover. */
const BUSTLE: Readonly<Record<Weather, number>> = { clear: 1, overcast: 1, fog: 1, rain: 0.5, snow: 0.6 }
/** Who flies high above the trees needs a view of the ground; a buzzard also needs the sun, which lifts it. */
const NEEDS: Readonly<Partial<Record<AnimalKind, readonly Weather[]>>> = { cranes: ['clear', 'overcast'], geese: ['clear', 'overcast'], buzzard: ['clear'] }

type Climate = Pick<Settings, 'season' | 'weather'>

/** Mean seconds between two visits of everybody who is about. */
export const visitsIn = ({ season, weather }: Climate): ReadonlyMap<AnimalKind, number> =>
  new Map(ANIMALS.flatMap((kind) => {
    const minutes = MINUTES[kind][season]
    return minutes === undefined || !(NEEDS[kind]?.includes(weather) ?? true) ? [] : [[kind, (minutes * 60) / BUSTLE[weather]] as const]
  }))

/** Insects around the player on a sunny day. */
const SWARM: Readonly<Record<Season, Readonly<Partial<Record<InsectKind, number>>>>> = {
  spring: { brimstone: 5, orangeTip: 4, bumblebee: 3, midge: 60 },
  summer: { brimstone: 2, peacock: 5, admiral: 3, demoiselle: 8, bumblebee: 4, midge: 120 },
  autumn: { admiral: 3, peacock: 1, bumblebee: 1, midge: 60 },
  lateAutumn: {},
  winter: {},
}
const FLYING_WEATHER: Readonly<Record<Weather, number>> = { clear: 1, overcast: 0.6, fog: 0.25, rain: 0, snow: 0 }

export const insectsIn = ({ season, weather }: Climate): Readonly<Record<InsectKind, number>> =>
  Object.fromEntries(INSECTS.map((kind) => [kind, Math.round((SWARM[season][kind] ?? 0) * FLYING_WEATHER[weather])])) as Record<InsectKind, number>

/** Who sings somewhere in the forest, how often compared to the others, and how many songs there are in a minute. */
const CHOIR: Readonly<Record<Season, { readonly perMinute: number; readonly voices: Readonly<Partial<Record<Voice, number>>> }>> = {
  spring: { perMinute: 15, voices: { blackbird: 3, chaffinch: 3, chiffchaff: 3, greatTit: 3, robin: 2, cuckoo: 2, woodPigeon: 1, drumming: 1.5 } },
  summer: { perMinute: 10, voices: { chaffinch: 2, chiffchaff: 2, oriole: 2.5, woodPigeon: 2, blackbird: 1, greatTit: 1, grasshopper: 4 } },
  autumn: { perMinute: 3.5, voices: { robin: 3, greatTit: 1.5, jay: 1, raven: 0.7, crane: 0.5 } },
  lateAutumn: { perMinute: 2.2, voices: { robin: 2, greatTit: 1, bullfinch: 1, raven: 1, jay: 0.7, goose: 0.6 } },
  winter: { perMinute: 1.6, voices: { bullfinch: 1.5, greatTit: 1.5, raven: 1, drumming: 0.4 } },
}
const SINGING_WEATHER: Readonly<Record<Weather, number>> = { clear: 1, overcast: 0.85, fog: 0.75, rain: 0.12, snow: 0.2 }

export interface Choir { readonly perMinute: number; readonly voices: readonly (readonly [voice: Voice, share: number])[] }

export const choirIn = ({ season, weather }: Climate): Choir => {
  const { perMinute, voices } = CHOIR[season]
  return { perMinute: perMinute * SINGING_WEATHER[weather], voices: Object.entries(voices) as [Voice, number][] }
}

/** Picks one of them; `roll` is 0..1. */
export const singerOf = ({ voices }: Choir, roll: number): Voice => {
  let left = roll * voices.reduce((sum, [, share]) => sum + share, 0)
  for (const [voice, share] of voices) if ((left -= share) <= 0) return voice
  return voices[0]![0]
}
