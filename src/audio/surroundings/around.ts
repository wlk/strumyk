import type { EnvironmentState } from '../../config/environment'
import type { Land } from './land'

/** Everything that the sounds of the forest go by, at one place and at one moment. */
export interface Around {
  readonly env: EnvironmentState
  readonly land: Land
  /** The wind of this moment: 0 is still, 1.4 a gust in a storm. */
  readonly gust: number
  /** How close the stream is, 1 at its edge, how fast it runs there, m/s, and how much of it is heard, 0..1. */
  readonly near: number
  readonly speed: number
  readonly lively: number
  /** Water that hangs in the trees, and insects in the air, 0..1. */
  readonly wetTrees: number
  readonly insects: number
  /** How much of the sky is open above the ears, 0 under a roof, and whether it is somebody with a hood who listens, not a camera. */
  readonly sky: number
  readonly onFoot: boolean
  /** So many times as much of a light wind in the crowns is heard: 1 on the way, more for somebody who sits still. */
  readonly crowns: number
}
