import { createRandom } from '../../core/random'
import type { FallenWood } from '../layout'
import type { Frame } from '../site'
import type { Board, Solid } from '../ruins/blocks'
import type { CutFace } from '../spots/timber'
import { terrainHeight } from '../terrain'
import { buildShed } from './feeder'
import { buildHide } from './hide'
import { FEEDER, HIDE } from './place'
import { builtOn, type Built } from './poles'

export { FEEDER, HIDE, TRAY } from './place'

/** The feeder and the hide. Their wood also belongs to that of the forest: it carries, stops and is seen like any other. */
export interface Feeder {
  readonly wood: readonly FallenWood[]
  /** The roof of the feeder, only for the picture. */
  readonly boards: readonly Board[]
  /** What stops people and things besides the wood: that roof and the screen of the hide, and what people walk on behind it. */
  readonly solids: readonly Solid[]
  readonly cuts: readonly CutFace[]
}

/** Numbers of their own: what the forest is made of does not change with them. */
const SEEDS = { feeder: 4021, hide: 4022 } as const

const standing = (frame: Frame): Built => builtOn(frame, terrainHeight(frame.x, frame.z))

export const createFeeder = (): Feeder => {
  const [shed, den] = [buildShed(standing(FEEDER), createRandom(SEEDS.feeder)), buildHide(standing(HIDE), createRandom(SEEDS.hide))]
  return { wood: [...shed.wood, ...den.wood], boards: shed.boards, solids: [...shed.solids, ...den.solids], cuts: [...shed.cuts, ...den.cuts] }
}
