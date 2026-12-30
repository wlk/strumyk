import { createBoards } from '../boards'
import { createFodder } from '../fodder'
import { createSpotDetails } from '../spotDetails'
import type { Studio, ViewPart } from './studio'

/** Leaves per metre of the setting that draws all of the hay. */
const LUSH = 36

/** The roof of the feeder, what lies in its tray, and the sawn ends of its poles. The poles themselves belong to the other wood of the forest. */
export class FeederPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror

  constructor({ layout: { feeder }, preset }: Studio) {
    this.objects = this.hiddenInMirror = [createBoards(feeder.boards), createFodder(preset.leavesPerMetre / LUSH), createSpotDetails({ brackets: [], cuts: feeder.cuts })]
  }
}
