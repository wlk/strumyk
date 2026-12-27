import * as THREE from 'three'
import { postureOf } from '../game/companionPosture'
import type { Companion } from '../game/companions'
import type { Simulation } from '../game/simulation'
import { faceOf, type Face } from '../player/face'
import { Figure } from '../player/figure'
import type { Drawn } from '../player/handling'
import { PlayerBody } from './playerBody'

interface Walker { readonly figure: Figure; readonly body: PlayerBody }
/** In so many pictures the spare body is drawn: only some of them have a new mirror image. */
const REHEARSAL = 8

/** The other players of a room, as they walk through this player's picture. */
export class CompanionsView {
  readonly group = new THREE.Group()
  private walkers: ReadonlyMap<number, Walker> = new Map()
  /**
   * A body for nobody, as soon as others can come. Shapes and shaders of a head take long to make: whoever comes first
   * would stop the picture. It is drawn as a point for a moment, and keeps the shader on the graphics card from then on.
   */
  private spare: PlayerBody | null = null
  private rehearsed = 0

  /** `drawn` tells where a thing appears in this picture. */
  update({ companions, physics }: Pick<Simulation, 'companions' | 'physics'>, drawn: Drawn, alpha: number, dt: number, shadow: boolean): void {
    const here = companions.all
    if (companions.expected) this.rehearse()
    if (here.length === 0 && this.walkers.size === 0) return
    this.keep(here)
    for (const companion of here) {
      const { figure, body } = this.walkers.get(companion.id)!
      body.update(figure.update(postureOf(companion, physics, drawn, alpha), dt), shadow)
    }
  }

  private rehearse(): void {
    if (this.rehearsed > REHEARSAL) return
    this.spare ??= this.bodyWith(faceOf(0))
    this.spare.group.visible = this.rehearsed++ < REHEARSAL
  }

  /** A body for everybody who is there, and none for those who left. */
  private keep(here: readonly Companion[]): void {
    const ids = new Set(here.map(({ id }) => id))
    if (ids.size === this.walkers.size && [...ids].every((id) => this.walkers.has(id))) return
    for (const [id, { body }] of this.walkers) if (!ids.has(id)) this.remove(body)
    this.walkers = new Map(here.map(({ id }) => [id, this.walkers.get(id) ?? { figure: new Figure(id, 'hanging'), body: this.bodyWith(faceOf(id)) }]))
  }

  private bodyWith(face: Face): PlayerBody {
    const body = new PlayerBody(face)
    this.group.add(body.group)
    return body
  }

  private remove(body: PlayerBody): void {
    this.group.remove(body.group)
    body.dispose()
  }

  dispose(): void {
    for (const { body } of this.walkers.values()) this.remove(body)
    if (this.spare) this.remove(this.spare)
    this.walkers = new Map()
    this.spare = null
  }
}
