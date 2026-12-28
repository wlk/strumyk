import type { Vec3 } from '../../core/math'
import { THROUGH } from '../../sim/iceSheet'
import { DIG } from '../../world/ground'
import { distanceToWalls } from '../../world/site'
import { SPECIES } from '../../world/treeSkeleton'
import { Puddles } from './puddles'
import type { Stage } from './stage'
import { Treading } from './treading'

const ROOT_REACH = 0.3
/** No tree has roots wider than this. */
const ROOTS_AT_MOST = 3
/** Foundations reach this far beyond the walls, metres. */
const FOUNDATION = 0.9

/** Where the shovel can work, and what is gone from the ground when it did. */
export class Digging {
  constructor(private readonly stage: Stage) { stage.events.on('soil', ({ action, position }, own) => { if (action !== 'daub' && action !== 'scrape') this.turnOver(position, own) }) }

  /** Why nobody can dig here. */
  obstacleAt(x: number, z: number): 'roots' | 'masonry' | 'thicket' | null {
    const { ground, trees } = this.stage
    if (distanceToWalls(x, z) < FOUNDATION) return 'masonry'
    if (!ground.canChange(x, z)) return 'thicket'
    const blocked = trees.between(x - ROOTS_AT_MOST, x + ROOTS_AT_MOST).some((t) => {
      const reach = SPECIES[t.species]!.radius * t.scale * 1.5 + SPECIES[t.species]!.footprint * t.scale + ROOT_REACH
      return Math.abs(t.x - x) < reach && Math.hypot(t.x - x, t.z - z) < reach
    })
    return blocked ? 'roots' : null
  }

  /** What happens to the ground, and not to the mud on wood above it, leaves no old marks and no ice behind. Whoever dug elsewhere tells of the ice themselves. */
  private turnOver({ x, z }: Vec3, own: boolean): void {
    const { marks, footwork } = this.stage.get(Treading)
    marks.erase(x, z, DIG.radius)
    this.stage.get(Puddles).marks.erase(x, z, DIG.radius)
    if (own) footwork.breakIce(x, z, DIG.radius, THROUGH)
  }
}
