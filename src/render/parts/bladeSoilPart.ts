import type * as THREE from 'three'
import { add, rotate, vec3, type Vec3 } from '../../core/math'
import { createRandom } from '../../core/random'
import type { Item } from '../../physics/physicsWorld'
import { SHOVEL } from '../../world/itemShapes'
import { BladeSoil, MOST, type BladeAt } from '../clods/bladeSoil'
import { clodMesh, createLooseClods, createLooseClodsDepth } from '../clods/clodMaterial'
import { NUMBERS } from '../clods/clodNumbers'
import { ochreAt } from '../clods/clodsLying'
import type { Frame, Studio, ViewPart } from './studio'
import { ThingsPart } from './thingsPart'

/** Shovels in one picture: a room has four players. */
const SHOVELS = 4
/** Clods on a shovel are seen from close by. */
const DETAIL = 2
/** The opening of the backpack, seen from the eyes: to the left, down and behind the back, metres. */
const BAG = { aside: 0.16, down: 0.5, behind: 0.3 } as const
/** The player themselves among those who have a shovel. Others have the number that they have in the room. */
const SELF = -1
/** So far below a blade soil can land on something that is not the ground, and so far around that place. Looked for from a little below the blade on. Metres. */
const BELOW = { from: 0.05, reach: 2.5, around: 0.4 } as const
const DOWN = vec3(0, -1, 0)
/** The middle of the blade, seen from the middle of the shovel. */
const BLADE = vec3((SHOVEL.neck + SHOVEL.tip) / 2, 0, 0)

const isShovel = (item: Item | undefined): item is Item => item?.kind === 'shovel'
/** Somebody with a shovel: where it is in this picture, how much soil lies on it, and the eyes and the direction of whoever holds it. */
interface Digger { readonly id: number; readonly shovel: BladeAt | null; readonly amount: number; readonly eye: Vec3; readonly yaw: number }
const bladeOf = ({ shovel }: Digger): Vec3 | null => shovel && add(shovel.position, rotate(shovel.rotation, BLADE))
const bagOf = ({ eye, yaw }: Digger): Vec3 =>
  vec3(eye.x - Math.cos(yaw) * BAG.aside + Math.sin(yaw) * BAG.behind, eye.y - BAG.down, eye.z + Math.sin(yaw) * BAG.aside + Math.cos(yaw) * BAG.behind)

/** The soil on the shovels of all players, and how it falls down or gets into the bag. */
export class BladeSoilPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly material = createLooseClods()
  private readonly depth = createLooseClodsDepth()
  private readonly drawn = clodMesh(DETAIL, this.material, MOST * SHOVELS)
  private readonly loads = new Map<number, BladeSoil>()
  private readonly random = createRandom(815)
  /** What was below a blade that had soil on it: wood and stones are higher than the ground. */
  private readonly landings = new Map<number, Vec3>()

  constructor(private readonly studio: Studio) {
    this.drawn.mesh.customDepthMaterial = this.depth
    this.drawn.mesh.castShadow = true
    this.objects = this.hiddenInMirror = [this.drawn.mesh]
  }

  update(frame: Frame): void {
    // Hardly ever anybody digs.
    if (this.loads.size === 0 && !this.isSoilOnBlades()) return this.show(0)
    const rows = this.drawn.rows.array as Float32Array
    const diggers = this.diggers(frame)
    for (const [id, load] of this.loads) if (load.isGone || diggers.every((digger) => digger.id !== id)) this.loads.delete(id)
    let count = 0
    for (const digger of diggers) {
      const load = this.loadOf(digger)
      if (!load || (count + MOST) * NUMBERS > rows.length) continue
      const blade = bladeOf(digger)
      const ochre = ochreAt(blade ? this.studio.sim.ground.changeAt(blade.x, blade.z) : 0)
      load.update(digger.shovel, digger.amount, ochre, { dt: frame.dt, bag: bagOf(digger), floorAt: this.floorBelow(digger, blade) })
      count += load.write(rows, count)
    }
    this.show(count)
  }

  private isSoilOnBlades(): boolean {
    const { hands, companions } = this.studio.sim
    return hands.soilOnBlade > 0 || companions.all.some(({ now }) => now.body.onBlade > 0)
  }

  private diggers({ alpha, pose: camera }: Frame): readonly Digger[] {
    const { eye, yaw } = camera.above?.gaze ?? camera
    const { hands, companions, physics } = this.studio.sim
    const drawn = this.studio.get(ThingsPart).drawnAt(alpha)
    const shovelIn = (things: readonly (Item | undefined)[]): BladeAt | null => { const shovel = things.find(isShovel); return shovel ? drawn(shovel) : null }
    return [
      { id: SELF, shovel: shovelIn(hands.things), amount: hands.soilOnBlade, eye, yaw },
      ...companions.all.map((companion): Digger => {
        const pose = companion.poseAt(alpha)
        return { id: companion.id, shovel: shovelIn(pose.held.map(({ id }) => physics.items.get(id))), amount: pose.body.onBlade, eye: companion.levelIn(pose, alpha), yaw: pose.yaw }
      }),
    ]
  }

  /** Nobody has a load as long as they never dig. */
  private loadOf({ id, amount }: Digger): BladeSoil | null {
    const known = this.loads.get(id)
    if (known || amount <= 0) return known ?? null
    const load = new BladeSoil(this.random)
    this.loads.set(id, load)
    return load
  }

  private floorBelow({ id, amount }: Digger, blade: Vec3 | null): (x: number, z: number) => number {
    const { ground, physics } = this.studio.sim
    if (blade && amount > 0) {
      const hit = physics.castRay(vec3(blade.x, blade.y - BELOW.from, blade.z), DOWN, BELOW.reach)
      if (hit && hit.owner.type !== 'item') this.landings.set(id, hit.point)
    }
    const landing = this.landings.get(id)
    return (x, z) => {
      const height = ground.nearHeight(x, z)
      return landing && Math.hypot(x - landing.x, z - landing.z) < BELOW.around ? Math.max(height, landing.y) : height
    }
  }

  private show(count: number): void {
    const { mesh, rows } = this.drawn
    mesh.visible = count > 0
    if (count === 0) return
    ;(mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = count
    rows.clearUpdateRanges()
    rows.addUpdateRange(0, count * NUMBERS)
    rows.needsUpdate = true
  }

  dispose(): void {
    this.drawn.mesh.geometry.dispose()
    this.material.dispose()
    this.depth.dispose()
  }
}
