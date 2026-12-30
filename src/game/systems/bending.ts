import { STEP } from '../../physics/physicsWorld'
import { BentTwigs, type Mover } from '../../sim/bentTwigs'
import { Gaze } from './gaze'
import type { Stage, System } from './stage'
import { Watching } from './watching'

/** The player and a camera on its flight among those who move: the others in the room have numbers from 0 on. */
const [SELF, CAMERA] = [-1, -2]
/** Nobody sees twigs that somebody bends further away from the player than this, metres. */
const SEEN = 16
/** Twigs touch the hair, too, metres above the eyes. A camera has no feet: it brushes through them from so far below it to so far above. */
const HAIR = 0.12
const LENS = { below: 0.9, above: 0.2 } as const

/** Twigs and plants give way to whoever moves through them. Everybody in a room knows where the others are, so nothing of it is told. */
export class Bending implements System {
  readonly twigs = new BentTwigs()

  constructor(private readonly stage: Stage) {}

  step(): void { this.twigs.step(STEP, this.movers()) }

  private movers(): readonly Mover[] {
    const { player, companions } = this.stage
    const { onlooker } = this.stage.get(Watching)
    if (onlooker) return [{ id: CAMERA, x: onlooker.x, z: onlooker.z, low: onlooker.y - LENS.below, high: onlooker.y + LENS.above }]
    const { feet } = player
    const { eye } = this.stage.get(Gaze).view
    return [
      // The eyes are ahead of the feet, more so when they look down, and it is them that no twig may touch.
      { id: SELF, x: (feet.x + eye.x) / 2, z: (feet.z + eye.z) / 2, low: feet.y, high: eye.y + HAIR },
      ...companions.all.flatMap(({ id, now: { feet: { x, y, z }, eyes } }): readonly Mover[] =>
        (Math.hypot(x - feet.x, z - feet.z) < SEEN ? [{ id, x, z, low: y, high: y + eyes.y + HAIR }] : [])),
    ]
  }
}
