import type { Vec3 } from '../core/math'
import { TOWER } from './site'
import { SITE_LEVEL } from './terrain'

/** What the player is told when it comes into view for the first time. */
export const SIGHTS = ['tower', 'view'] as const
export type Sight = (typeof SIGHTS)[number]
export const NO_SIGHTS: ReadonlySet<Sight> = new Set()

const NEAR_TOWER = 10

const noticed: Readonly<Record<Sight, (feet: Vec3) => boolean>> = {
  tower: ({ x, z }) => Math.hypot(x - TOWER.x, z - TOWER.z) < NEAR_TOWER,
  view: ({ x, y, z }) => y > SITE_LEVEL + TOWER.floors[2] - 0.3 && Math.hypot(x - TOWER.x, z - TOWER.z) < TOWER.inner * 1.6,
}

/** What somebody with the feet at this place sees, and what of it is new. */
export const seeSights = (seen: ReadonlySet<Sight>, feet: Vec3): { readonly seen: ReadonlySet<Sight>; readonly news: readonly Sight[] } => {
  const news = SIGHTS.filter((sight) => !seen.has(sight) && noticed[sight](feet))
  return news.length > 0 ? { seen: new Set([...seen, ...news]), news } : { seen, news }
}
