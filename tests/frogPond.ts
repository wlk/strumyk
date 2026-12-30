import { frogsIn, type FrogLife } from '../src/config/frogs'
import type { Season, Weather } from '../src/config/settings'
import { clamp } from '../src/core/math'
import { createRandom } from '../src/core/random'
import type { Walker } from '../src/sim/frogs/alarm'
import { Pondlife, type Eyes, type Frog, type FrogNews } from '../src/sim/frogs/pondlife'
import { Shore } from '../src/sim/frogs/shore'
import { WaterSim } from '../src/sim/waterSim'
import { extentOf } from '../src/world/places'

export const STEP = 1 / 60
/** Radius of the pond, metres. Its water stands at height 0. */
export const POND = 6
const HALF = 26

/** The middle of the real pond, along the stream. */
export const POND_X = (() => { const [from, to] = extentOf('pond'); return (from + to) / 2 })()

/** Gentle shores, half a metre deep in the middle, level ground around it. */
export const bedOf = (x: number, z: number): number => clamp((Math.hypot(x, z) - POND) * 0.15, -0.5, 0.35)

export const pond = (bed: (x: number, z: number) => number = bedOf): { readonly water: WaterSim; readonly shore: Shore } => {
  const cells = Math.round((HALF * 2) / 0.1)
  const water = new WaterSim({ nx: cells, nz: cells, cell: 0.1, minX: -HALF, minZ: -HALF, bed, seepage: 0, closed: true })
  water.fillTo(0)
  return { water, shore: new Shore(water, { heightAt: bed, isFree: () => true }) }
}

/** The life of a season, which has to have some. */
export const lifeIn = (season: Season, weather: Weather = 'overcast'): FrogLife => {
  const life = frogsIn({ season, weather })
  if (!life) throw new Error(`No frogs in ${season} with ${weather}`)
  return life
}

/** Yaw 0 looks toward -z. */
export const eyesAt = (x: number, z: number, yaw = 0): Eyes => ({ x, z, yaw })
/** Somebody who stands there. */
export const walkerAt = (x: number, z: number, more: Partial<Walker> = {}): Walker => ({ x, z, speed: 0, isCrouching: false, ...more })
export const isThere = ({ doing }: Frog): boolean => doing !== 'hides'

export interface Visit { readonly eyes: Eyes; readonly walkers: readonly Walker[] }
/** Frogs at the pond, lived through step by step. `where` tells who is there and where they look. */
export const visitPond = (season: Season, { seed = 1, weather = 'overcast' as Weather, shore = pond().shore } = {}) => {
  const life = new Pondlife(shore, createRandom(seed))
  life.configure(lifeIn(season, weather))
  const run = (seconds: number, where: (time: number) => Visit, look: (time: number, visit: Visit) => void = () => undefined): readonly FrogNews[] => {
    const news: FrogNews[] = []
    for (let time = 0; time < seconds; time += STEP) {
      const visit = where(time)
      news.push(...life.step(STEP, visit.eyes, visit.walkers))
      look(time, visit)
    }
    return news
  }
  return { life, run }
}

/** Milliseconds of one step, from the quickest of several rounds: the others tell how busy the computer is with something else. */
export const costOf = (step: () => void, { rounds = 8, steps = 800 } = {}): number => Math.min(...Array.from({ length: rounds }, () => {
  const start = performance.now()
  for (let n = 0; n < steps; n++) step()
  return (performance.now() - start) / steps
}))

/** Nobody is close, and the camera looks away from the pond. */
export const away: Visit = { eyes: eyesAt(0, POND + 7, Math.PI), walkers: [walkerAt(0, POND + 7)] }
/** Lets frogs come while nobody looks, and returns one that sits. */
export const settled = (season: Season, seed = 1) => {
  const visit = visitPond(season, { seed })
  visit.run(40, () => away)
  const frog = visit.life.frogs.find(({ doing }) => doing === 'sits')
  if (!frog) throw new Error('Nobody came')
  return { ...visit, frog }
}
/** A place on land, so many metres behind a frog that looks at the water from the edge. */
export const behind = ({ x, z }: { readonly x: number; readonly z: number }, metres: number): { readonly x: number; readonly z: number } => {
  const share = (Math.hypot(x, z) + metres) / Math.hypot(x, z)
  return { x: x * share, z: z * share }
}
