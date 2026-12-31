import type { Passing } from '../../sim/fauna/watcher'
import { Approach } from './approach'
import type { Stage } from './stage'

/** Somebody who looks at the forest without being in it: a camera on its flight. Yaw 0 looks toward -z. `passes`: the way on which it goes. */
export interface Onlooker { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly passes?: Passing }

/** A camera that turns up further away than this has jumped: its place is made at once, metres. */
const JUMP = 40

/** Which part of the forest is alive: the one around the player, or the one around a camera that looks at it from elsewhere. */
export class Watching {
  private camera: Onlooker | null = null

  constructor(private readonly stage: Stage) {}

  /** Null while nobody but the player looks at the forest. */
  get onlooker(): Onlooker | null { return this.camera }
  /** Where along the stream the forest is alive. */
  get x(): number { return (this.camera ?? this.stage.player.feet).x }

  /**
   * A camera looks at the forest from somewhere else, or with null no longer. The part of the forest around it is alive
   * then instead of the one around the player: things lie there, the water runs, and animals show themselves to it.
   * The player stays where they are and finds nothing meanwhile. Only for somebody who walks alone: the others in a
   * room count on this forest being alive where its player stands.
   *
   * Where the camera jumps, the forest is made at once, but no time passes for it there as it does where a player arrives:
   * that would be seconds without the things that hold the water back, and a dam of an earlier walk would let its pond
   * go. Whoever shows the picture waits a moment instead, while the steps go on as always.
   */
  watch(onlooker: Onlooker | null): void {
    const before = this.x
    this.camera = onlooker
    if (Math.abs(this.x - before) > JUMP) this.stage.get(Approach).appear(this.x)
  }
}
