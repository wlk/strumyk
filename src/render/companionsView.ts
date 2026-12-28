import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import type { Vec3 } from '../core/math'
import { postureOf } from '../game/companionPosture'
import type { Companion } from '../game/companions'
import type { Simulation } from '../game/simulation'
import { Figure } from '../player/figure'
import type { Drawn } from '../player/handling'
import { clothingFor, type Clothing } from '../player/clothing'
import { Dressing } from '../player/dressing'
import { CHILLY } from '../player/look'
import { solesOf } from '../player/soles'
import type { Booted } from '../sim/litter/othersInLeaves'
import type { Skins } from './head/skinGeometry'
import { PlayerBody } from './playerBody'
import { Rehearsal, type Compile } from './rehearsal'
import { isReady } from './wardrobe'

/** Everybody feels the same air a little differently: what they may wear, most of them first. */
const wornBySome = (environment: EnvironmentState): readonly Clothing[] => [0, -CHILLY, CHILLY].map((chilly) => clothingFor(environment, chilly))

interface Walker extends Booted { readonly figure: Figure; readonly dressing: Dressing; readonly body: PlayerBody; soles: Booted['soles'] }

/** The other players of a room, as they walk through this player's picture. */
export class CompanionsView {
  readonly group = new THREE.Group()
  private walkers: ReadonlyMap<number, Walker> = new Map()
  /** Null as long as nobody may come. */
  private rehearsal: Rehearsal | null = null
  private ready = true

  /** `load`: called as soon as somebody may come, and again if that fails. `keepsDry`: whether rain does not get to a place. */
  constructor(private readonly load: () => Promise<Skins>, private readonly compile?: Compile, private readonly keepsDry?: (place: Vec3) => boolean) {}

  /** False while somebody is here, or may come, who cannot be drawn yet. */
  get isReady(): boolean { return this.ready }

  /** Everybody with both boots as they are drawn. */
  get boots(): ReadonlyMap<number, Booted> { return this.walkers }

  /** `drawn` tells where a thing appears in this picture, `unseen` that the loading screen is in front of it. */
  update({ companions, physics, environment, footwork }: Pick<Simulation, 'companions' | 'physics' | 'environment'> & Partial<Pick<Simulation, 'footwork'>>, drawn: Drawn, alpha: number, dt: number, shadow: boolean, unseen = false): void {
    const here = companions.all
    if (!companions.expected && here.length === 0 && this.walkers.size === 0) return
    this.rehearsal ??= new Rehearsal(this.load, this.group, wornBySome(environment), this.compile)
    // Nobody is shown before everything is there that they are drawn with: that takes about a second.
    const skins = this.rehearsal.step(unseen)
    this.ready = skins !== null
    if (!skins) return
    this.keep(here, (id) => {
      const clothing = clothingFor(environment, companions.lookOf(id).chilly)
      // The weather may be another one than when all was made ready.
      while (!isReady(clothing, true, unseen)) if (!unseen) return null
      return this.addBody(skins, clothing)
    })
    for (const companion of here) {
      const walker = this.walkers.get(companion.id)
      if (!walker) { this.ready = false; continue }
      const { figure, dressing, body } = walker
      const pose = figure.update(postureOf(companion, physics, drawn, alpha, footwork && ((feet) => footwork.footingAround(feet))), dt)
      const look = companions.lookOf(companion.id)
      const { clothing, hood } = dressing.update(environment, pose.get('head')!.position, look, dt, this.keepsDry)
      body.wear(look, clothing)
      body.dirty(companion.now.dirt)
      body.update(pose, shadow, hood)
      walker.soles = solesOf(pose)
    }
  }

  /** A body for everybody who is there, and none for those who left. `make` gives null as long as their clothes are not ready. */
  private keep(here: readonly Companion[], make: (id: number) => PlayerBody | null): void {
    const ids = new Set(here.map(({ id }) => id))
    if (ids.size === this.walkers.size && [...ids].every((id) => this.walkers.has(id))) return
    for (const [id, { body }] of this.walkers) if (!ids.has(id)) this.remove(body)
    this.walkers = new Map(here.flatMap(({ id }): (readonly [number, Walker])[] => {
      const known = this.walkers.get(id)
      if (known) return [[id, known]]
      const body = make(id)
      return body ? [[id, { figure: new Figure(id, 'hanging'), dressing: new Dressing(id), body, soles: [] }]] : []
    }))
  }

  private addBody(skins: Skins, clothing: Clothing): PlayerBody {
    const body = new PlayerBody(skins, clothing)
    this.group.add(body.group)
    return body
  }

  private remove(body: PlayerBody): void {
    this.group.remove(body.group)
    body.dispose()
  }

  dispose(): void {
    for (const { body } of this.walkers.values()) this.remove(body)
    this.rehearsal?.dispose()
    this.walkers = new Map()
  }
}
