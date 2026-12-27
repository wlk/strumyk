import type { TreePlacement } from '../layout'
import { placeIn, type Frame } from '../site'
import { zAt } from '../stream'
import { speciesIndex } from '../treeSkeleton'
import { footing } from '../woods'
import { BOUGH_TREE } from './hollows'
import { FRAMES } from './places'

/** leanX and leanZ tilt the tree along the axes of the world, radians. */
type Row = readonly [species: string, a: number, b: number, scale: number, leanX: number, leanZ: number, yaw: number]

const { clearing, bowl, hollow, giant, pile } = FRAMES

/** Trees that can be recognised in the photos, in the axes of their place. */
const TREES: readonly (readonly [frame: Frame, rows: readonly Row[]])[] = [
  [clearing, [
    ['brokenBeech', 1.7, 5.6, 1, 0.05, 0.03, 0.6], ['beech', -8, 4.4, 1.3, 0.02, 0, 2], ['twinOak', 7.4, 3.4, 1, 0.04, 0, 0.35],
    ['sapling', 0.4, -4.4, 1.55, 0.16, -0.06, 1], ['sapling', 3.4, -5.2, 1.2, -0.08, 0.05, 4],
  ]],
  [pile, [['oak', 2.9, 2.9, 1.1, 0, 0, 1], ['beech', -4.6, 2.2, 1.05, 0.03, 0, 3]]],
  [hollow, [
    ['twinBeech', -1.6, -3.7, 1.15, 0, 0, 0.5], ['bentBeech', 3.7, -3.6, 1.15, 0, 0.06, 1.4], ['twinBeech', 7.4, 1.4, 0.95, -0.04, 0, 2.3], ['beech', -4.4, 4.6, 1.25, 0, 0.05, 4], ['bentBeech', 1.8, 4.6, 0.9, 0.05, 0, 5],
  ]],
  [bowl, [
    ['beech', ...BOUGH_TREE, 1.2, 0.03, 0, 0.8], ['twinBeech', 5.6, -7.6, 1, 0, 0, 3], ['beech', -7.6, -7.9, 1.15, -0.04, 0, 1], ['oak', 9.6, 4.6, 1.15, 0, 0, 2], ['bentBeech', -9.4, 4.2, 1.05, 0, 0, 0.2],
  ]],
  [giant, [['beech', 2.2, 5.6, 1.35, 0, -0.05, 1], ['beech', -8.9, -1.6, 1.4, 0.05, 0, 2.6]]],
]

/** The same for the valley, given by x and the distance from the stream. */
const VALLEY: readonly Row[] = [
  // Above and below the path: beeches that lean out over the slope, one of them with a split foot.
  ['beech', -122.4, 9.6, 1.05, 0.04, -0.2, 1], ['twinBeech', -101.2, 6.4, 0.9, -0.05, -0.12, 1.2], ['beech', -113.6, 9.9, 1.15, -0.05, -0.16, 3], ['pole', -108.6, 6.2, 1.1, 0.18, -0.4, 2], ['bentBeech', -80.6, 9.7, 1, 0.05, -0.1, 4],
  // Beside the pale trunk: an oak that leans over the water, and hazels.
  ['oak', -90.6, 6.2, 0.95, 0.1, -0.24, 2], ['hazel', -83.6, 4.4, 1.05, 0.1, -0.16, 0], ['hazel', -91.6, -2.6, 1, 0.12, 0.2, 3],
  // At the mouth of the side brook.
  ['twinOak', -143.2, -3.6, 0.8, 0.05, 0.08, 1.7], ['alder', -151.2, -3.2, 0.95, 0.08, 0.1, 0.4],
]

// One shape of each will do: every shape takes memory on the graphics card.
const placed = ([name, , , scale, leanX, leanZ, yaw]: Row, [x, z]: readonly [number, number]): Omit<TreePlacement, 'id'> =>
  ({ species: speciesIndex(name), shape: 0, x, y: footing(name, x, z, scale), z, yaw, scale, leanX, leanZ })

export const SPOT_TREES: readonly Omit<TreePlacement, 'id'>[] = [
  ...TREES.flatMap(([frame, rows]) => rows.map((row) => placed(row, placeIn(frame, row[1], row[2])))), ...VALLEY.map((row) => placed(row, [row[1], zAt(row[1], row[2])])),
]
