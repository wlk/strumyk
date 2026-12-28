import { TRACKS } from '../../world/animalTracks'
import { TrackMap } from '../trackMap'
import type { ViewPart } from './studio'

/** Prints of animals in deep mud. The ground draws them, from this map. */
export class TracksPart implements ViewPart {
  private readonly map = new TrackMap(TRACKS)

  dispose(): void { this.map.dispose() }
}
