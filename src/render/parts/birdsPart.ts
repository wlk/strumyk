import { Birdlife } from '../../game/systems/birdlife'
import { STEP } from '../../physics/physicsWorld'
import { FlyingBirds } from '../birds/flyingBirds'
import type { Frame, Studio, ViewPart } from './studio'

/** No bird comes nearer to the eyes than this, metres. A camera flies faster than a walker, and meets them from closer by. */
const ROOM = { walker: 2.2, camera: 3.6 } as const

/** Birds in the air: they pass over the forest, or hunt over open water. */
export class BirdsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly birds = new FlyingBirds()

  constructor(private readonly studio: Studio) { this.objects = this.hiddenInMirror = [this.birds.group] }

  get count(): number { return this.birds.count }

  update({ alpha, pose: { eye, apart } }: Frame): void {
    const { sky } = this.studio.sim.get(Birdlife)
    this.birds.update(sky.passages, sky.time - (1 - alpha) * STEP, { x: eye.x, y: eye.y, z: eye.z, room: apart ? ROOM.camera : ROOM.walker })
  }
  dispose(): void { this.birds.dispose() }
}
