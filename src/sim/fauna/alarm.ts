import type { AnimalKind } from '../../config/fauna'
import { clamp01, lerp, levelDistance } from '../../core/math'
import { boldness } from './trust'
import type { Range } from './walking'
import type { Watcher } from './watcher'

/** They notice somebody who walks up to them at this distance, metres. High in the sky nobody cares. */
const NOTICES: Readonly<Partial<Record<AnimalKind, number>>> = {
  squirrel: 8, roeDeer: 25, wildBoar: 21, fox: 23, hare: 15, hedgehog: 3.4, tits: 4, blackbird: 7.5, jay: 12, woodpecker: 10, bullfinches: 6, mallards: 13,
}
/**
 * Those at the beginning of a walk have been there first and stand not far away. They let everybody come this near, metres, however shy
 * they are: otherwise the first steps would end the scene before they have looked up.
 */
const CURIOUS = 12
/** How much of that is left, by how fast somebody is, m/s: who stands still is part of the forest, who sneaks is noticed late, who runs early. */
const SPEEDS = { still: 0.5, sneaks: 1.3, runs: 3 } as const
const NOISE = { still: 0.35, sneaks: 0.55, walks: 1, runs: 1.45 } as const
/** Whoever passes by or walks away frightens them less than somebody who comes straight up to them. Cosine of the angle, and what is left. */
const COMING = { from: -0.2, to: 0.7, passing: 0.6 } as const

/** Those with keen eyes and long legs look up before they run, for so many seconds. The curious ones take their time. */
const LOOKS: Readonly<Partial<Record<AnimalKind, Range>>> = { roeDeer: [0.45, 1.1], wildBoar: [0.4, 0.9], fox: [0.25, 0.7], hare: [0.3, 0.9] }
const CURIOUS_LOOK: Range = [1.7, 2.3]
/** Closer than this share of the usual distance there is no time for that. */
const AT_ONCE = 0.55

interface Shy { readonly kind: AnimalKind; readonly isCurious: boolean; readonly shyness: number }

/** Closer than this somebody who moves like that frightens it, metres. */
export const alarmAt = ({ kind, isCurious, shyness }: Shy, watcher: Watcher, at: { readonly x: number; readonly z: number }): number => {
  if (watcher.isCamera) return 0
  const { speedX, speedZ } = watcher
  const [speed, away] = [Math.hypot(speedX, speedZ), Math.max(1e-6, levelDistance(watcher, at))]
  const usual = (isCurious ? CURIOUS : (NOTICES[kind] ?? 0) * shyness) * boldness(watcher)
  if (speed < SPEEDS.still) return usual * NOISE.still
  const coming = ((at.x - watcher.x) * speedX + (at.z - watcher.z) * speedZ) / (away * speed)
  const noise = speed < SPEEDS.sneaks ? NOISE.sneaks : speed > SPEEDS.runs ? NOISE.runs : NOISE.walks
  return usual * noise * lerp(COMING.passing, 1, clamp01((coming - COMING.from) / (COMING.to - COMING.from)))
}

/** For how long it looks at somebody before it runs, seconds. Null for those who are gone at once, and where there is no time. */
export const lookBeforeFlight = ({ kind, isCurious }: Shy, distance: number, alarm: number): Range | null =>
  (isCurious ? CURIOUS_LOOK : distance < alarm * AT_ONCE ? null : LOOKS[kind] ?? null)
