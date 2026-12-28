import { clamp } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import { printed, splashed, trodden, WALKED, washed, type Dirt, type Under, type Worn } from '../../player/dirt'
import type { Side } from '../../player/skeleton'
import { Building } from './building'
import { Environment } from './environment'
import type { Stage, System } from './stage'
import { Stream } from './stream'
import { Walking } from './walking'

/** Mud shows on a boot within a moment and not all at once, per second. */
const SHOWS = 1.2
const shows = (now: number, goal: number): number => now + clamp(goal - now, -SHOWS * STEP, SHOWS * STEP)

/** Mud and water on the boots and trousers of this player. The others see them, and all see the prints. */
export class Boots implements System {
  private worn: Worn = WALKED
  private shown: Dirt = WALKED

  constructor(private readonly stage: Stage) {
    // Water that flies up from the own boots, and not from a stone that somebody threw.
    stage.events.on('splash', ({ itemId, strength, position: { x, z } }, own) => {
      if (own && itemId === null) this.worn = splashed(this.worn, { strength, murk: stage.get(Stream).silt.at(x, z) })
    })
  }

  /** As it is to be seen. */
  get dirt(): Dirt { return this.shown }

  /** A boot comes down. Returns how much mud it leaves there, 0..1. */
  tread(side: Side, under: Under): number {
    const mud = printed(this.worn, side, under)
    this.worn = trodden(this.worn, side, under, this.stage.player.pace)
    return mud
  }

  step(): void {
    this.worn = washed(this.worn, this.rinse, STEP)
    const { worn: { boots, trousers, soaked }, shown } = this
    if (boots === shown.boots && trousers === shown.trousers && soaked === shown.soaked) return
    this.shown = { boots: shows(shown.boots, boots), trousers: shows(shown.trousers, trousers), soaked: shows(shown.soaked, soaked) }
  }

  private get rinse() {
    const { stage } = this
    const { feet, speed } = stage.player
    const { waterDepth: depth } = stage.get(Walking)
    const { rainRate } = stage.get(Environment).now
    const rain = rainRate > 0 && !stage.get(Building).keepsDry(feet) ? rainRate : 0
    if (depth <= 0) return { depth: 0, speed, flow: 0, murk: 0, rain }
    const { x, z } = stage.water.sim.velocityAt(feet.x, feet.z)
    return { depth, speed, flow: Math.hypot(x, z), murk: stage.get(Stream).silt.at(feet.x, feet.z), rain }
  }
}
