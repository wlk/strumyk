import { FEEDER } from './feeder/place'
import { SAND_PIT } from './land/forms'
import { MOUNTAIN } from './land/mountain'
import { zAt } from './stream'

export type LandmarkKind = 'falls' | 'trunk' | 'roots' | 'tangle' | 'tree' | 'pond' | 'path' | 'brook' | 'shelter' | 'pile' | 'peak' | 'crag' | 'mound' | 'gully' | 'feeder' | 'shovel'

/** A place worth finding. The map shows it once the player has been there. */
export interface Landmark {
  readonly id: string
  readonly name: string
  readonly kind: LandmarkKind
  readonly x: number
  readonly z: number
  /** From this close it counts as found, metres. */
  readonly reach: number
}

type Row = readonly [id: string, name: string, kind: LandmarkKind, x: number, distance: number, reach: number]

/** From upstream to downstream. Distances are from the stream centre, + is the right bank. */
const ROWS: readonly Row[] = [
  ['canyon', 'The canyon', 'crag', -372, 0, 9],
  ['sideBrook', 'Side brook', 'brook', -146.4, -2.2, 5],
  ['slopePath', 'Path on the slope', 'path', -112, 7.9, 5],
  ['paleTrunk', 'Pale trunk', 'trunk', -86, 1.4, 6],
  ['upperFalls', 'Upper falls', 'falls', -52, 0, 7],
  ['wedgedTrunk', 'Wedged trunk', 'trunk', -30.2, 0.2, 6],
  ['lowerFalls', 'Lower falls', 'falls', -17, 0, 6],
  ['roots', 'Bare roots', 'roots', 15.2, 2.2, 5],
  ['mossyTrunk', 'Mossy trunk', 'trunk', 20.3, 5.9, 6],
  ['trunkBridge', 'Trunk bridge', 'trunk', 32.3, 1.4, 6],
  ['tangle', 'Tangle of branches', 'tangle', 56.4, 3.7, 6],
  ['oaks', 'Old oaks', 'tree', 71.4, 3.7, 7],
  ['driftwood', 'Driftwood', 'tangle', 101.6, 1.2, 6],
  ['pond', 'Pond', 'pond', 132, 0, 14],
  ['shelter', 'Shelter of sticks', 'shelter', 155.5, 11.8, 6],
  ['bentBough', 'Bent bough', 'trunk', 278.3, 12.8, 6],
  ['poles', 'Old poles', 'pile', 326, 7.2, 6],
  ['beechHollow', 'Beech hollow', 'tree', 562, -7.4, 6],
  ['fallenGiant', 'Fallen giant', 'trunk', 590.5, 9.2, 8],
]

/** On the land beside the valley, also from upstream to downstream. There distances from the stream mean nothing: these are plain x and z. */
const ON_LAND: readonly (readonly [id: string, name: string, kind: LandmarkKind, x: number, z: number, reach: number])[] = [
  ['humps', 'Low humps', 'mound', -398, 29, 9],
  ['ledges', 'Rock ledges', 'crag', -297, 26, 8],
  ['dryGully', 'Dry gully', 'gully', -21.4, -28, 7],
  // As far as to the hide, from where people see it first.
  ['feeder', 'Deer feeder', 'feeder', FEEDER.x, FEEDER.z, 17.5],
  ['hollowWay', 'Hollow way', 'path', 36, -34, 6],
  ['rockyTop', 'Rocky top', 'peak', MOUNTAIN.x, MOUNTAIN.z, 8],
  ['meadowHill', 'Meadow hill', 'peak', 226, 33, 8],
  ['sandPit', 'Old sand pit', 'crag', SAND_PIT.x, SAND_PIT.z, 9],
  ['greyCrags', 'Grey crags', 'crag', 398, -32, 8],
  ['oldRiverBed', 'Old river bed', 'gully', 476, -34, 8],
  ['threeMounds', 'Three mounds', 'mound', 546, 28.5, 9],
  ['lakeBluff', 'Lake bluff', 'peak', 628, 30, 8],
]

export const LANDMARKS: readonly Landmark[] = [
  ...ROWS.map(([id, name, kind, x, distance, reach]) => ({ id, name, kind, x, z: zAt(x, distance), reach })),
  ...ON_LAND.map(([id, name, kind, x, z, reach]) => ({ id, name, kind, x, z, reach })),
]

export const SHOVEL_ID = 'shovel'
/** The shovel is somewhere else in every game, and the player carries it around. */
export const shovelLandmark = (x: number, z: number): Landmark => ({ id: SHOVEL_ID, name: 'Shovel', kind: 'shovel', x, z, reach: 5 })

export interface Discovery {
  readonly known: ReadonlySet<string>
  /** Seen for the first time. */
  readonly found: readonly Landmark[]
}

/** What somebody who stands at x, z adds to the places already known. */
export const discover = (known: ReadonlySet<string>, landmarks: readonly Landmark[], x: number, z: number): Discovery => {
  const found = landmarks.filter((mark) => !known.has(mark.id) && Math.hypot(mark.x - x, mark.z - z) <= mark.reach)
  return found.length > 0 ? { known: new Set([...known, ...found.map(({ id }) => id)]), found } : { known, found }
}
