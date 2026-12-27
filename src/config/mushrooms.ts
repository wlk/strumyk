import type { Season } from './settings'

/** Fungi of forests in northern Poland. The order is that of `EnvironmentState.mushrooms`. */
export const MUSHROOMS = [
  'elfCup', 'morel', 'chanterelle', 'pennyBun', 'flyAgaric', 'honeyFungus', 'cloudedFunnel', 'oysterMushroom', 'velvetShank', 'tinderFungus',
] as const
export type MushroomKind = (typeof MUSHROOMS)[number]

type PerSeason = Readonly<Partial<Record<Season, number>>>
interface Habit {
  /** What it grows out of. Those in the soil are gone below snow and where somebody dug. */
  readonly on: 'soil' | 'wood'
  /** Share of its places where it has come up, 0..1. A season that is missing: only the threads in the soil or in the wood live on. */
  readonly up: PerSeason
}

export const HABITS: Readonly<Record<MushroomKind, Habit>> = {
  elfCup: { on: 'wood', up: { winter: 0.2, spring: 1 } },
  morel: { on: 'soil', up: { spring: 1 } },
  chanterelle: { on: 'soil', up: { summer: 1, autumn: 0.45 } },
  pennyBun: { on: 'soil', up: { summer: 0.45, autumn: 1 } },
  flyAgaric: { on: 'soil', up: { autumn: 1, lateAutumn: 0.2 } },
  honeyFungus: { on: 'wood', up: { autumn: 1, lateAutumn: 0.5 } },
  cloudedFunnel: { on: 'soil', up: { autumn: 0.35, lateAutumn: 0.9 } },
  oysterMushroom: { on: 'wood', up: { lateAutumn: 0.8, winter: 0.4 } },
  velvetShank: { on: 'wood', up: { lateAutumn: 0.5, winter: 0.75 } },
  // Hard as wood: the same hoofs stay for years, as on the fallen beech in the photos.
  tinderFungus: { on: 'wood', up: { spring: 1, summer: 1, autumn: 1, lateAutumn: 1, winter: 1 } },
}

/** How many of each kind are up, in the order of `MUSHROOMS`. */
export const mushroomsUp = (season: Season, snowCover: number): readonly number[] =>
  MUSHROOMS.map((kind) => {
    const { on, up } = HABITS[kind]
    return (up[season] ?? 0) * (on === 'soil' ? 1 - Math.min(1, snowCover) : 1)
  })
