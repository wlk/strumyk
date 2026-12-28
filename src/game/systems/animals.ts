import { insectsIn, type InsectKind, type Voice } from '../../config/fauna'
import type { Season, Settings } from '../../config/settings'
import type { Vec3 } from '../../core/math'
import { createRandom } from '../../core/random'
import { STEP } from '../../physics/physicsWorld'
import { Habitat } from '../../sim/fauna/habitat'
import { sightThrough } from '../../sim/fauna/watcher'
import { Wildlife } from '../../sim/fauna/wildlife'
import { Environment } from './environment'
import type { Moment, Stage, System } from './stage'

/** An animal lets itself be heard. */
export interface CallEvent { readonly type: 'call'; readonly voice: Voice; readonly position: Vec3 }

/** Animals have a sequence of their own: the forest does not change with them. */
const WILDLIFE_SEED = 4711
/** From here on the stream is no place for ducks and kingfishers. */
const FROZEN = 0.2

/** Animals and insects around the player. */
export class Animals implements System {
  readonly wildlife: Wildlife
  private flying: Readonly<Record<InsectKind, number>>

  constructor(private readonly stage: Stage) {
    const { layout, trees, ground, water, settings } = stage
    const surface = { heightAt: (x: number, z: number) => ground.heightAt(x, z), surfaceAt: (x: number, z: number) => water.sim.surfaceAt(x, z) }
    this.wildlife = new Wildlife(new Habitat(layout, trees, surface), createRandom(WILDLIFE_SEED))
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
    for (const call of this.wildlife.step(STEP, this.watcher(yaw), this.isFrozen)) this.stage.events.add({ type: 'call', ...call })
  }

  /**
   * Somebody is there already when the walk begins, wherever that is. `yaw` is the direction of the view.
   * Only before the first picture: later on nobody may appear out of nothing.
   */
  welcome(season: Season, yaw: number): void { this.wildlife.open(season, this.wildlife.sceneAt(this.watcher(yaw), this.isFrozen)) }

  private watcher(yaw: number): { readonly x: number; readonly z: number; readonly yaw: number; readonly range: number } {
    const { x, z } = this.stage.player.feet
    return { x, z, yaw, range: sightThrough(this.stage.get(Environment).now.fogDensity) }
  }

  private get isFrozen(): boolean { return this.stage.get(Environment).now.ice > FROZEN }
}
