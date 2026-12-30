import type * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import type { Vec3 } from '../core/math'
import type { Clothing } from '../player/clothing'
import type { Dirt } from '../player/dirt'
import { Dressing } from '../player/dressing'
import { Figure, type Posture } from '../player/figure'
import type { Look } from '../player/look'
import { solesOf } from '../player/soles'
import type { Booted } from '../sim/litter/othersInLeaves'
import type { Skins } from './head/skinGeometry'
import { PlayerBody } from './playerBody'

/** Whether rain does not get to a place. */
export type KeepsDry = (place: Vec3) => boolean
/** What everybody who is drawn at this moment has in common. */
export interface Light { readonly environment: EnvironmentState; readonly dt: number; /** The sun throws shadows. */ readonly shadow: boolean; readonly keepsDry?: KeepsDry }

/** Somebody with a head, as others see them. The body that players see of themselves has none, because the camera sits in it. */
export class WholeBody implements Booted {
  private readonly figure: Figure
  private readonly dressing: Dressing
  private readonly body: PlayerBody
  /** Both boots as they are drawn. */
  soles: Booted['soles'] = []

  /** `seed`: people blink, look around and dress at moments of their own. */
  constructor(skins: Skins, clothing: Clothing, seed: number) {
    this.body = new PlayerBody(skins, clothing)
    this.figure = new Figure(seed, 'hanging')
    this.dressing = new Dressing(seed)
  }

  get group(): THREE.Group { return this.body.group }

  update(posture: Posture, look: Look, dirt: Dirt, { environment, dt, shadow, keepsDry }: Light): void {
    const pose = this.figure.update(posture, dt)
    const { clothing, hood } = this.dressing.update(environment, pose.get('head')!.position, look, dt, keepsDry)
    this.body.wear(look, clothing)
    this.body.dirty(dirt)
    this.body.update(pose, shadow, hood)
    this.soles = solesOf(pose)
  }

  dispose(): void { this.body.dispose() }
}
