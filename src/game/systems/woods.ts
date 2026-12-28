import { STEP } from '../../physics/physicsWorld'
import { Forest } from '../../sim/forest'
import { Environment } from './environment'
import type { Stage, System } from './stage'

/** A tree moves, and drops what it carries: water and snow, each 0..1. */
export interface ShakeEvent { readonly type: 'shake'; readonly treeId: number; readonly drops: number; readonly snow: number; readonly strength: number }
/** This player shook a tree in the direction (x, z), for the others in the room to repeat. */
export interface ShakeDeed { readonly type: 'shake'; readonly treeId: number; readonly strength: number; readonly x: number; readonly z: number }

/** The trees get as wet or as white as the weather makes them: steps, and seconds in each. */
const SETTLING = { steps: 60, seconds: 0.5 } as const

/** Trees sway, get wet and white, and let it all fall when somebody shakes them. */
export class Woods implements System {
  readonly forest: Forest

  constructor(private readonly stage: Stage) {
    this.forest = new Forest(stage.layout.trees)
    this.settle()
  }

  /** At once, before anybody looks: at the beginning, and where season and weather jump. */
  settle(): void {
    const env = { ...this.stage.get(Environment).now, settling: true }
    for (let i = 0; i < SETTLING.steps; i++) this.forest.update(SETTLING.seconds, env)
  }

  step(): void {
    const { now, isGuided } = this.stage.get(Environment)
    this.forest.update(STEP, { ...now, settling: isGuided })
  }

  /** Push a tree in the direction (x, z), and tell the others. */
  shakeTree(treeId: number, strength: number, x: number, z: number): void {
    this.stage.deeds.add({ type: 'shake', treeId, strength, x, z })
    this.shake({ type: 'shake', treeId, strength, x, z }, true)
  }

  /** `own` is false for what another player did to a tree. */
  shake({ treeId, strength, x, z }: ShakeDeed, own: boolean): void {
    const { drops, snow } = this.forest.shake(treeId, strength, x, z)
    this.stage.events.add({ type: 'shake', treeId, drops, snow, strength }, own)
  }
}
