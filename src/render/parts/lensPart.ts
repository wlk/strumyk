import type { GameEvent } from '../../game/events'
import { Building } from '../../game/systems/building'
import { createRandom } from '../../core/random'
import { Lens } from '../../sim/lens'
import { LensView } from '../lensView'
import { throwAtLens, type Looker } from '../onTheLens'
import { SMOOTHEST, type Frame, type Studio, type ViewPart } from './studio'

const SEED = 2311

/** What sticks to the lens for a moment: rain, splashes, mud, snow, a bit of a leaf. */
export class LensPart implements ViewPart {
  readonly onLens
  readonly lens = new Lens()
  private readonly view = new LensView()
  private readonly random = createRandom(SEED)
  /** Null while the camera is not at the eyes of the player: that one flies or hangs somewhere and stays clean. */
  private looker: Looker | null = null

  constructor(private readonly studio: Studio) { this.onLens = [this.view.mesh] }

  handle(event: GameEvent): void { if (this.looker) throwAtLens(event, this.lens, this.looker, this.random) }

  update({ pose: { eye, yaw, pitch, apart, above }, env: { rainRate, snowRate }, dt }: Frame): void {
    const { lens, studio: { sim, layout, camera } } = this
    if (apart || above) {
      this.looker = null
      lens.wipe()
    } else {
      this.looker = { feet: sim.player.feet, eye, yaw, treeAt: (id) => layout.trees[id] ?? null }
      const open = sim.get(Building).keepsDry(eye) ? 0 : 1
      lens.step(Math.min(dt, SMOOTHEST), { rain: rainRate * open, snow: snowRate * open, pitch })
    }
    this.view.show(lens.marks, camera.aspect)
  }

  dispose(): void { this.view.dispose() }
}
