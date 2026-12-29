import { STEP } from '../../physics/physicsWorld'
import { shovelIn } from '../../world/thingNumbers'
import { carriedIds, type LyingThing } from '../savedWalk'
import { Surroundings } from '../surroundings'
import { every } from './clock'
import { Environment } from './environment'
import type { Stage, System } from './stage'
import { Watching } from './watching'

/** Seconds that things get to come to rest, and the water to fill its bed. */
export interface WarmUp { readonly settleSeconds: number; readonly waterSeconds: number }

const GATHER_SECONDS = 0.25
/** After a jump to a place nobody has been to. */
const ARRIVAL: WarmUp = { settleSeconds: 1, waterSeconds: 3 }
/** A camera flies more than twice as fast as anybody runs, so the forest ahead of it is made in more portions per step. */
const PORTIONS = { player: 1, camera: 3 } as const

/** The forest comes to life where the player walks to, and at once where they arrive. */
export class Approach implements System {
  private readonly surroundings: Surroundings
  private readonly isDue = every(GATHER_SECONDS, 0)

  constructor(private readonly stage: Stage) {
    const { layout, physics, ground, water, saved } = stage
    const environment = stage.get(Environment)
    // The shovel is no part of any section, it exists from the beginning.
    this.surroundings = new Surroundings(layout, physics, ground, water, () => environment.now.inflow,
      saved?.things.filter(({ id }) => id !== shovelIn(layout)), saved ? new Set(carriedIds(saved)) : undefined)
  }

  /** Things of an earlier walk that lie in places which are not there yet. */
  get waiting(): readonly LyingThing[] { return this.surroundings.waiting }

  step(): void {
    const { x, onlooker } = this.stage.get(Watching)
    this.surroundings.follow(x, onlooker ? PORTIONS.camera : PORTIONS.player)
    if (this.isDue()) this.stage.physics.gather(x)
  }

  /** Bring a place to life at once, with everything lying still and the water running. `goesOn`: an earlier walk ended here. */
  arrive(x: number, { settleSeconds, waterSeconds }: WarmUp = ARRIVAL, goesOn = false): void {
    const { physics, water } = this.stage
    const { inflow } = this.stage.get(Environment).now
    if (!this.appear(x)) return
    if (!goesOn) {
      physics.settle(settleSeconds)
      water.settle(inflow, waterSeconds)
      return
    }
    // Everything lies where it lay. It holds the water back from the first moment, or the pond behind it would run out.
    for (let t = 0; t < waterSeconds; t += STEP) water.update(physics.nearby, STEP, inflow)
  }

  /** Make a place at once without any time passing there. Returns whether anything was missing. */
  appear(x: number): boolean {
    const { physics, water } = this.stage
    const isNew = this.surroundings.complete(x)
    physics.gather(x)
    water.focusOn(x)
    return isNew
  }
}
