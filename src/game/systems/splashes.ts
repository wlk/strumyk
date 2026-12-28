import { smoothstep, vec3, type Vec3 } from '../../core/math'
import { createRandom } from '../../core/random'
import { fall, spatter, type Drop, type FloorAt } from '../../sim/spatter'
import { splatter } from '../../sim/wetMarks'
import { Puddles } from './puddles'
import type { Stage } from './stage'
import { Stream } from './stream'
import { Treading } from './treading'

/**
 * Something went into the water. `velocity` is how it went in, m/s: whoever is told of the splash throws up drops of their own
 * from that. `drops` is what it threw into the air, with the places where they come down.
 */
export interface SplashEvent { readonly type: 'splash'; readonly itemId: number | null; readonly position: Vec3; readonly strength: number; readonly size: number; readonly velocity: Vec3; readonly drops: readonly Drop[] }
/** What went in, where and how. */
export type Plunge = Omit<SplashEvent, 'type' | 'drops'>
/** Height of the water surface, or null where there is none, and the metres of water below it. */
export interface Pool { readonly surface: number | null; readonly depth: number }

/** Splashes have a sequence of their own: the forest does not change with them. */
const SPRAY_SEED = 2718
/**
 * What a splash stirs up from the bed: as muddy as `most` under a strong one, in a cloud `around` metres wide and
 * `wider` per metre of the thing. Water deeper than `depth` sizes of the thing keeps it off the bed, from the first
 * number a little, from the second altogether.
 */
const STIR = { most: 0.85, around: 0.15, wider: 2.2, depth: [1.5, 5] } as const
/** Under more ice than this no water comes out. */
const CLOSED = 0.5
/** A thing that goes in pushes the water aside: within so many metres around it, and so hard at a full splash. */
const SHOVE = { around: 0.12, most: 0.07 } as const

/** Water that flies up where something goes into the stream, and what comes of it. */
export class Splashes {
  private readonly spray = createRandom(SPRAY_SEED)

  constructor(private readonly stage: Stage) {}

  /** The water at one place, as a splash finds it. */
  poolAt({ x, z }: Vec3): Pool {
    const { sim } = this.stage.water
    return { surface: sim.surfaceAt(x, z), depth: sim.depthAt(x, z) }
  }

  /** A thing pushes the water aside. Look at the pool before: the splash is made of the water that was there. */
  shove({ x, z }: Vec3, size: number, strength: number): void {
    this.stage.water.sim.disturb(x, z, SHOVE.around + size, strength * SHOVE.most)
  }

  /**
   * Water flies up, and where it comes down on dry ground it leaves a mark that dries. `pool` is the water as it was before
   * the thing pushed it aside, for those who have done that already. Without `spray` nothing flies: the splash is only seen
   * and heard. `own` is false for a splash that another player told of.
   */
  splash(plunge: Plunge, { pool = this.poolAt(plunge.position), spray = true, own = true }: { readonly pool?: Pool; readonly spray?: boolean; readonly own?: boolean } = {}): SplashEvent {
    const { itemId, position, velocity, size, strength } = plunge
    const { stage } = this
    const [{ x, z }, { surface, depth }] = [position, pool]
    const open = spray && surface !== null && stage.get(Treading).ice.coverAt(x, z) <= CLOSED
    const drops = open ? spatter({ position: vec3(x, surface, z), velocity, size, depth }, this.spray).map((launch) => fall(launch, this.floorAt)) : []
    if (open) stage.get(Stream).silt.stir(x, z, STIR.around + size * STIR.wider, strength * STIR.most * (1 - smoothstep(...STIR.depth, depth / size)))
    this.wet(drops)
    const event = { type: 'splash', itemId, position, strength, size, velocity, drops } as const
    stage.events.add(event, own)
    return event
  }

  private wet(drops: readonly Drop[]): void {
    const { marks } = this.stage.get(Puddles)
    for (const { landing, radius, vx, vz, delay, flight, inWater } of drops) {
      if (inWater) continue
      for (const stain of splatter(landing.x, landing.z, radius, Math.atan2(vz, vx), this.spray)) marks.add(stain, delay + flight)
    }
  }

  /** The highest of ground and water: where a drop comes down. */
  private readonly floorAt: FloorAt = (x, z) => {
    const ground = this.stage.ground.heightAt(x, z)
    const surface = this.stage.water.sim.surfaceAt(x, z)
    return surface !== null && surface > ground ? { height: surface, water: true } : { height: ground, water: false }
  }
}
