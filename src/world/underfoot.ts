import { isIndoors } from './site'
import { terrainMasks } from './terrain'

/** Ground that sounds and feels different from the leaves of the forest floor. */
export type GroundKind = 'earth' | 'grass' | 'moss' | 'sand'

/** The ground counts as one of these where so much of it is, 0..1. */
const MOST = 0.5

/** What a boot comes down on where neither leaves nor snow, water or mud hide it. Null on the plain forest floor. */
export const groundKindAt = (x: number, z: number): GroundKind | null => {
  if (isIndoors(x, z)) return 'earth'
  const { sand, trodden, turf, moss } = terrainMasks(x, z)
  // Moss also grows between the grass of a meadow, and sand is washed over everything beside the water.
  const kinds: readonly (readonly [GroundKind, number])[] = [['sand', sand], ['earth', trodden], ['grass', turf], ['moss', moss]]
  return kinds.find(([, share]) => share > MOST)?.[0] ?? null
}
