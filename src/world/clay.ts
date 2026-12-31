import { SAND_PIT } from './land/forms'
import { SCARP } from './spots/places'
import { zAt } from './stream'

/** The bank of location 9: where its wall begins and ends along the stream, and how far from the water its middle is, metres. */
const [[from], [to]] = [SCARP[0]!, SCARP.at(-1)!]
const [middle, aside] = SCARP[Math.floor(SCARP.length / 2)]!

/**
 * Where pale clay comes to light, with only a stain of loam here and there: `reach` metres around x and z. People dug the one for their walls, and
 * location 9 shows the other. Everywhere else it is left to chance.
 */
export const CLAY_AT: readonly { readonly x: number; readonly z: number; readonly reach: number }[] = [
  { x: SAND_PIT.x, z: SAND_PIT.z + SAND_PIT.reach[1] / 2, reach: SAND_PIT.reach[0] * 1.6 },
  { x: middle, z: zAt(middle, aside), reach: to - from },
]
