import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { postureOf } from '../game/companionPosture'
import type { Companion } from '../game/companions'
import type { Simulation } from '../game/simulation'
import type { Drawn } from '../player/handling'
import { clothingFor, type Clothing } from '../player/clothing'
import { CHILLY } from '../player/look'
import type { Booted } from '../sim/litter/othersInLeaves'
import type { Skins } from './head/skinGeometry'
import { Rehearsal, type Compile } from './rehearsal'
import { isReady } from './wardrobe'
import { WholeBody, type KeepsDry } from './wholeBody'

/** Everybody feels the same air a little differently: what they may wear, most of them first. */
const wornBySome = (environment: EnvironmentState): readonly Clothing[] => [0, -CHILLY, CHILLY].map((chilly) => clothingFor(environment, chilly))

/** The other players of a room, as they walk through this player's picture. */
export class CompanionsView {
  readonly group = new THREE.Group()
  private walkers: ReadonlyMap<number, WholeBody> = new Map()
  /** Null as long as nobody may come. */
  private rehearsal: Rehearsal | null = null
  private ready = true

  /** `load`: called as soon as somebody may come, and again if that fails. */
  constructor(private readonly load: () => Promise<Skins>, private readonly compile?: Compile, private readonly keepsDry?: KeepsDry) {}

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
      return this.addBody(skins, clothing, id)
    })
    for (const companion of here) {
      const walker = this.walkers.get(companion.id)
      if (!walker) { this.ready = false; continue }
      const posture = postureOf(companion, physics, drawn, alpha, footwork && ((feet) => footwork.footingAround(feet)))
      walker.update(posture, companions.lookOf(companion.id), companion.now.dirt, { environment, dt, shadow, keepsDry: this.keepsDry })
    }
  }

  /** A body for everybody who is there, and none for those who left. `make` gives null as long as their clothes are not ready. */
  private keep(here: readonly Companion[], make: (id: number) => WholeBody | null): void {
    const ids = new Set(here.map(({ id }) => id))
    if (ids.size === this.walkers.size && [...ids].every((id) => this.walkers.has(id))) return
    for (const [id, walker] of this.walkers) if (!ids.has(id)) this.remove(walker)
    this.walkers = new Map(here.flatMap(({ id }): (readonly [number, WholeBody])[] => {
      const walker = this.walkers.get(id) ?? make(id)
      return walker ? [[id, walker]] : []
    }))
  }

  private addBody(skins: Skins, clothing: Clothing, id: number): WholeBody {
    const body = new WholeBody(skins, clothing, id)
    this.group.add(body.group)
    return body
  }

  private remove(body: WholeBody): void {
    this.group.remove(body.group)
    body.dispose()
  }

  dispose(): void {
    for (const walker of this.walkers.values()) this.remove(walker)
    this.rehearsal?.dispose()
    this.walkers = new Map()
  }
}
