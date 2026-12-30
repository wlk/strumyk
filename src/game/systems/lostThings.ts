import { vec3, type Vec3 } from '../../core/math'
import { WORLD } from '../../world/stream'
import { isSpareStone } from '../../world/thingNumbers'
import { every } from './clock'
import { Handiwork } from './handiwork'
import type { Stage, System } from './stage'
import { Watching } from './watching'

export const RECYCLE_SECONDS = 1
/** So close to the ends of the stream, or so far below the ground, nothing can be reached any more, metres. */
const MARGIN = 2.5
const BELOW = 1.5
/** Things come back at least this far from everybody, metres, unless they fell so deep that they never land. */
const OUT_OF_SIGHT = 14
const BOTTOMLESS = -20
const DROP_HEIGHT = 0.3
const STILL = vec3(0, 0, 0)

/** What floats away or leaves the world comes back where it started, out of sight. Stones that somebody asked for started nowhere: they are gone. */
export class LostThings implements System {
  private readonly isDue = every(RECYCLE_SECONDS)

  constructor(private readonly stage: Stage) {}

  /** At the ends of the stream, or below the ground. */
  isLost({ x, y, z }: Vec3): boolean {
    return x > WORLD.maxX - MARGIN || x < WORLD.minX + MARGIN || y < this.stage.ground.heightAt(x, z) - BELOW
  }

  step(): void {
    if (!this.isDue()) return
    const { physics, layout, ground, player, companions } = this.stage
    const { onlooker } = this.stage.get(Watching)
    // A camera sees as well as a walker: nothing turns up again in front of it.
    const walkers = [player.feet, ...(onlooker ? [onlooker] : []), ...companions.all.map(({ now }) => now.feet)]
    const held = this.stage.get(Handiwork).gear.hands.item?.id
    for (const item of physics.nearby) {
      const { id, body } = item
      if (!body.isEnabled() || held === id || physics.isTaken(id) || physics.led.has(id)) continue
      const p = body.translation()
      if (isSpareStone(layout, id) && this.isLost(p)) physics.setStored(item, true)
      const spawn = layout.items[id]
      if (!spawn || !this.isLost(p) || (p.y > BOTTOMLESS && walkers.some((feet) => Math.hypot(spawn.x - feet.x, spawn.z - feet.z) < OUT_OF_SIGHT))) continue
      body.setTranslation(vec3(spawn.x, ground.heightAt(spawn.x, spawn.z) + DROP_HEIGHT, spawn.z), true)
      body.setLinvel(STILL, true)
      body.setAngvel(STILL, true)
    }
  }
}
