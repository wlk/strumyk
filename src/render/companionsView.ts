import * as THREE from 'three'
import { vec3 } from '../core/math'
import type { Companion } from '../game/companions'
import type { Simulation } from '../game/simulation'
import type { Item } from '../physics/physicsWorld'
import { Figure } from '../player/figure'
import { footingAround } from '../player/footing'
import type { HandState } from '../player/hands'
import { eyesAt } from '../player/head'
import type { BonePose } from '../player/skeleton'
import { solesOf } from '../player/soles'
import type { Booted } from '../sim/litter/othersInLeaves'
import { PlayerBody } from './playerBody'
import { gripsOf } from './playerView'

/** Free way ahead of the chest of somebody else: nobody looks whether they stand in front of a trunk, metres. */
const ROOM_AHEAD = 0.75
const EMPTY: HandState = { mode: 'empty' }

interface Walker extends Booted { readonly figure: Figure; readonly body: PlayerBody; soles: Booted['soles'] }

/** The other players of a room, as they walk through this player's picture. */
export class CompanionsView {
  readonly group = new THREE.Group()
  private walkers: ReadonlyMap<number, Walker> = new Map()

  /** Everybody with both boots as they are drawn. */
  get boots(): ReadonlyMap<number, Booted> { return this.walkers }

  /** `drawn` tells where a thing appears in this picture. */
  update(sim: Simulation, drawn: (item: Item) => BonePose, alpha: number, dt: number, shadow: boolean): void {
    const here = sim.companions.all
    if (here.length === 0 && this.walkers.size === 0) return
    this.keep(here)
    for (const companion of here) this.pose(sim, companion, this.walkers.get(companion.id)!, drawn, alpha, dt, shadow)
  }

  /** A body for everybody who is there, and none for those who left. */
  private keep(here: readonly Companion[]): void {
    const ids = new Set(here.map(({ id }) => id))
    if (ids.size === this.walkers.size && [...ids].every((id) => this.walkers.has(id))) return
    for (const [id, walker] of this.walkers) if (!ids.has(id)) this.remove(walker)
    this.walkers = new Map(here.map(({ id }) => [id, this.walkers.get(id) ?? this.add()]))
  }

  private add(): Walker {
    const walker: Walker = { figure: new Figure(), body: new PlayerBody(false), soles: [] }
    this.group.add(walker.body.group)
    return walker
  }

  private remove({ body }: Walker): void {
    this.group.remove(body.group)
    body.dispose()
  }

  private pose(sim: Simulation, companion: Companion, walker: Walker, drawn: (item: Item) => BonePose, alpha: number, dt: number, shadow: boolean): void {
    const { feet, yaw, pitch, eyes, motion, grounded, stride, held, drag, kick, shaking, thrown } = companion.poseAt(alpha)
    walker.body.wear(sim.companions.lookOf(companion.id))
    const { physics, ground } = sim
    const level = vec3(feet.x, feet.y + eyes, feet.z)
    const item = physics.items.get(held?.id ?? drag?.id ?? -1) ?? null
    const state: HandState = !item ? EMPTY : held ? { mode: 'holding', itemId: item.id } : { mode: 'dragging', itemId: item.id, anchor: drag!.anchor }
    const posture = walker.figure.update({
      feet, level, yaw, pitch, motion, grounded, stride, footing: footingAround(physics, feet), thrown, free: ROOM_AHEAD,
      kick: kick && { stretch: kick.stretch, at: kick.at, floor: kick.sweeps ? (x, z) => ground.nearHeight(x, z) : null },
      grips: gripsOf(item?.body.isEnabled() ? item : null, state, shaking, eyesAt(level, yaw, pitch), yaw, drawn),
    }, dt)
    walker.body.update(posture, shadow)
    walker.soles = solesOf(posture)
  }

  dispose(): void {
    for (const walker of this.walkers.values()) this.remove(walker)
    this.walkers = new Map()
  }
}
