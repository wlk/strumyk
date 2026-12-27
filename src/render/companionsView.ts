import * as THREE from 'three'
import { postureOf } from '../game/companionPosture'
import type { Companion } from '../game/companions'
import type { Simulation } from '../game/simulation'
import { Figure } from '../player/figure'
import type { Drawn } from '../player/handling'
import { PlayerBody } from './playerBody'

interface Walker { readonly figure: Figure; readonly body: PlayerBody }

/** The other players of a room, as they walk through this player's picture. */
export class CompanionsView {
  readonly group = new THREE.Group()
  private walkers: ReadonlyMap<number, Walker> = new Map()

  /** `drawn` tells where a thing appears in this picture. */
  update({ companions: { all: here }, physics }: Simulation, drawn: Drawn, alpha: number, dt: number, shadow: boolean): void {
    if (here.length === 0 && this.walkers.size === 0) return
    this.keep(here)
    for (const companion of here) {
      const { figure, body } = this.walkers.get(companion.id)!
      body.update(figure.update(postureOf(companion, physics, drawn, alpha), dt), shadow)
    }
  }

  /** A body for everybody who is there, and none for those who left. */
  private keep(here: readonly Companion[]): void {
    const ids = new Set(here.map(({ id }) => id))
    if (ids.size === this.walkers.size && [...ids].every((id) => this.walkers.has(id))) return
    for (const [id, walker] of this.walkers) if (!ids.has(id)) this.remove(walker)
    this.walkers = new Map(here.map(({ id }) => [id, this.walkers.get(id) ?? this.add()]))
  }

  private add(): Walker {
    const walker = { figure: new Figure(), body: new PlayerBody(false) }
    this.group.add(walker.body.group)
    return walker
  }

  private remove({ body }: Walker): void {
    this.group.remove(body.group)
    body.dispose()
  }

  dispose(): void {
    for (const walker of this.walkers.values()) this.remove(walker)
    this.walkers = new Map()
  }
}
