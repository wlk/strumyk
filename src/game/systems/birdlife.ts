import type { Settings } from '../../config/settings'
import type { Manner, SkyBird } from '../../config/skyBirds'
import { createRandom } from '../../core/random'
import { STEP } from '../../physics/physicsWorld'
import type { SkyWatcher } from '../../sim/birds/passages'
import { SkyLife } from '../../sim/birds/skyLife'
import { sightThrough } from '../../sim/fauna/watcher'
import { Animals } from './animals'
import { Environment } from './environment'
import type { Moment, Stage, System } from './stage'
import { Watching } from './watching'

/** Birds have a sequence of their own: neither the forest nor its animals change with them. */
const SKY_SEED = 4713
/** Height of the eyes of a walker above their feet, metres. */
const EYES = 1.6

/** Birds in the air over the player, or around a camera on its flight. Everybody in a room sees birds of their own. */
export class Birdlife implements System {
  readonly sky: SkyLife

  constructor(private readonly stage: Stage) {
    this.sky = new SkyLife(stage.get(Animals).habitat, createRandom(SKY_SEED))
    this.sky.configure(stage.settings)
  }

  configure(settings: Settings): void { this.sky.configure(settings) }

  step({ intent: { yaw } }: Moment): void {
    for (const call of this.sky.step(STEP, this.watcher(yaw))) this.stage.events.add({ type: 'call', ...call })
  }

  /** Somebody of this kind comes now instead of whenever they like. False if there is no way for them here. */
  summon(bird: SkyBird, manner: Manner, yaw: number): boolean { return this.sky.summon(bird, manner, this.watcher(yaw)) }

  private watcher(ownYaw: number): Omit<SkyWatcher, 'speedX' | 'speedZ'> {
    const { feet } = this.stage.player
    const { onlooker } = this.stage.get(Watching)
    const { x, y, z, yaw } = onlooker ?? { x: feet.x, y: feet.y + EYES, z: feet.z, yaw: ownYaw }
    return { x, y, z, yaw, isCamera: onlooker !== null, range: sightThrough(this.stage.get(Environment).now.fogDensity) }
  }
}
