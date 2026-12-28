import { Frogs } from '../../game/systems/frogs'
import { FrogsView } from '../frogs/frogsView'
import { SpawnView } from '../frogs/spawnView'
import { LitterPart } from './litterPart'
import type { Frame, Studio, ViewPart } from './studio'
import { WaterPart } from './waterPart'

/** Loose leaves lie flat this far around the middle of a frog, metres, and so high above the ground. */
const NEST = { radius: 0.065, high: 0.006 } as const

/** Frogs at still water, and their spawn in it. */
export class FrogsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly view: FrogsView
  private readonly spawn: SpawnView

  constructor(private readonly studio: Studio) {
    const { sim, preset } = studio
    const { ground, water } = sim
    const leaves = () => studio.get(LitterPart).view.litter
    this.view = new FrogsView({
      cell: preset.terrainCell,
      heightAt: (x, z) => ground.heightAt(x, z),
      addRing: (x, z, strength) => studio.get(WaterPart).surface.addRing(x, z, strength),
      get arrivals() { return leaves().arrivals },
      flatten: (x, y, z) => {
        const litter = leaves()
        const lies = litter.loftAt(x, z) > 0
        litter.lay({ x, y, z, yaw: 0 }, { long: NEST.radius, wide: NEST.radius }, sim.environment)
        return lies ? NEST.high : 0
      },
    })
    this.spawn = new SpawnView((x, z) => water.sim.surfaceAt(x, z))
    this.objects = this.hiddenInMirror = [this.view.group, this.spawn.mesh]
  }

  update({ alpha, dt, pose }: Frame): void {
    const { life, spawn } = this.studio.sim.get(Frogs)
    this.view.update(life.frogs, alpha, dt, pose.eye)
    this.spawn.update(spawn.clumps, dt, pose.eye)
  }

  dispose(): void {
    this.view.dispose()
    this.spawn.dispose()
  }
}
