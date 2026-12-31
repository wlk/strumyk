import { insectsIn, type InsectKind, type Voice } from '../../config/fauna'
import type { Season, Settings } from '../../config/settings'
import type { Vec3 } from '../../core/math'
import { createRandom } from '../../core/random'
import { STEP } from '../../physics/physicsWorld'
import { Habitat } from '../../sim/fauna/habitat'
import { Stirring, type Stir } from '../../sim/fauna/stirring'
import { sightThrough, type Standpoint } from '../../sim/fauna/watcher'
import { Wildlife } from '../../sim/fauna/wildlife'
import { looseDepth } from '../../sim/litter/looseDepth'
import { Environment } from './environment'
import { Sitting } from './sitting'
import type { Moment, Stage, System } from './stage'
import { Watching } from './watching'

/** An animal lets itself be heard. */
export interface CallEvent { readonly type: 'call'; readonly voice: Voice; readonly position: Vec3 }
/**
 * An animal digs, turns the soil over or steps into the leaves. `leaves` is how deep these lie there, metres, `isWet` whether it stands in water. Every
 * player has animals of their own: nobody tells the others of it.
 */
export interface StirEvent extends Stir { readonly type: 'stir'; readonly leaves: number; readonly isWet: boolean }

/** Animals have a sequence of their own: the forest does not change with them. */
const WILDLIFE_SEED = 4711
/** Water as deep as this is stepped into, metres. */
const WET = 0.02
/** From here on the stream is no place for ducks and kingfishers. */
const FROZEN = 0.2

/** Animals and insects around the player, or around a camera on its flight. */
export class Animals implements System {
  readonly wildlife: Wildlife
  /** The forest as animals know it. Whoever lives in it besides them shares it. */
  readonly habitat: Habitat
  private readonly stirring = new Stirring()
  private flying: Readonly<Record<InsectKind, number>>

  constructor(private readonly stage: Stage) {
    const { layout, trees, ground, water, settings } = stage
    const surface = { heightAt: (x: number, z: number) => ground.heightAt(x, z), surfaceAt: (x: number, z: number) => water.sim.surfaceAt(x, z) }
    this.habitat = new Habitat(layout, trees, surface)
    this.wildlife = new Wildlife(this.habitat, createRandom(WILDLIFE_SEED))
    this.wildlife.configure(settings)
    this.flying = insectsIn(settings)
  }

  /** How many insects of every kind fly at the moment. They are only drawn. */
  get insects(): Readonly<Record<InsectKind, number>> { return this.flying }

  configure(settings: Settings): void {
    this.wildlife.configure(settings)
    this.flying = insectsIn(settings)
  }

  step({ intent: { yaw } }: Moment): void {
    const watcher = this.watcher(yaw)
    for (const call of this.wildlife.step(STEP, watcher, this.isFrozen)) this.stage.events.add({ type: 'call', ...call })
    for (const stir of this.stirring.step(STEP, this.wildlife.animals, watcher)) this.report(stir)
  }

  private report(stir: Stir): void {
    const { ground, water, events } = this.stage
    const { x, z } = stir.position
    events.add({ type: 'stir', ...stir, leaves: looseDepth(x, z, { ground, water: water.sim }, this.stage.get(Environment).now), isWet: water.sim.depthAt(x, z) > WET })
  }

  /**
   * Somebody is there already when the walk begins, wherever that is. `yaw` is the direction of the view.
   * Only before the first picture: later on nobody may appear out of nothing.
   */
  welcome(season: Season, yaw: number): void { this.wildlife.open(season, this.wildlife.sceneAt(this.watcher(yaw), this.isFrozen)) }

  /** A camera has jumped here in the dark. Those whom it meets first are there already. */
  greet(season: Season): void { this.wildlife.populate(season, this.wildlife.sceneAt(this.watcher(0), this.isFrozen)) }

  /** Whom the animals see, or from where the camera sees them. `ownYaw`: where the player looks. */
  private watcher(ownYaw: number): Standpoint {
    const { feet } = this.stage.player
    const { onlooker } = this.stage.get(Watching)
    const { x, z, yaw } = onlooker ?? { x: feet.x, z: feet.z, yaw: ownYaw }
    return { x, z, yaw, ...(onlooker && { isCamera: true, eye: onlooker.y, ...(onlooker.passes && { passes: onlooker.passes }) }), range: sightThrough(this.stage.get(Environment).now.fogDensity), stillness: this.stage.get(Sitting).stillness }
  }

  private get isFrozen(): boolean { return this.stage.get(Environment).now.ice > FROZEN }
}
